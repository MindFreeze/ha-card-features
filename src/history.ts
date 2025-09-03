import { computeDomain, type HomeAssistant } from "custom-card-helpers";
import { isNumericEntity } from "./hass";

export interface HistoryStates {
  [entityId: string]: EntityHistoryState[];
}

export interface EntityHistoryState {
  /** state */
  s: string;
  /** attributes */
  a: Record<string, any>;
  /** last_changed; if set, also applies to lu */
  lc?: number;
  /** last_updated */
  lu: number;
}

export interface HistoryStreamMessage {
  states: HistoryStates;
  start_time?: number; // Start time of this historical chunk
  end_time?: number; // End time of this historical chunk
}

class HistoryStream {
  hass: HomeAssistant;

  hoursToShow?: number;

  combinedHistory: HistoryStates;

  constructor(hass: HomeAssistant, hoursToShow?: number) {
    this.hass = hass;
    this.hoursToShow = hoursToShow;
    this.combinedHistory = {};
  }

  processMessage(streamMessage: HistoryStreamMessage): HistoryStates {
    if (!this.combinedHistory || !Object.keys(this.combinedHistory).length) {
      this.combinedHistory = streamMessage.states;
      return this.combinedHistory;
    }
    if (!Object.keys(streamMessage.states).length) {
      // Empty messages are still sent to
      // indicate no more historical events
      return this.combinedHistory;
    }
    const purgeBeforePythonTime = this.hoursToShow
      ? (new Date().getTime() - 60 * 60 * this.hoursToShow * 1000) / 1000
      : undefined;
    const newHistory: HistoryStates = {};
    for (const entityId of Object.keys(this.combinedHistory)) {
      newHistory[entityId] = [];
    }
    for (const entityId of Object.keys(streamMessage.states)) {
      newHistory[entityId] = [];
    }
    for (const entityId of Object.keys(newHistory)) {
      if (
        entityId in this.combinedHistory &&
        entityId in streamMessage.states
      ) {
        const entityCombinedHistory = this.combinedHistory[entityId];
        const lastEntityCombinedHistory =
          entityCombinedHistory[entityCombinedHistory.length - 1];
        newHistory[entityId] = entityCombinedHistory.concat(
          streamMessage.states[entityId]
        );
        if (
          streamMessage.states[entityId][0].lu < lastEntityCombinedHistory.lu
        ) {
          // If the history is out of order we have to sort it.
          newHistory[entityId] = newHistory[entityId].sort(
            (a, b) => a.lu - b.lu
          );
        }
      } else if (entityId in this.combinedHistory) {
        newHistory[entityId] = this.combinedHistory[entityId];
      } else {
        newHistory[entityId] = streamMessage.states[entityId];
      }
      // Remove old history
      if (purgeBeforePythonTime && entityId in this.combinedHistory) {
        const expiredStates = newHistory[entityId].filter(
          (state) => state.lu < purgeBeforePythonTime
        );
        if (!expiredStates.length) {
          continue;
        }
        newHistory[entityId] = newHistory[entityId].filter(
          (state) => state.lu >= purgeBeforePythonTime
        );
        if (
          newHistory[entityId].length &&
          newHistory[entityId][0].lu === purgeBeforePythonTime
        ) {
          continue;
        }
        // Update the first entry to the start time state
        // as we need to preserve the start time state and
        // only expire the rest of the history as it ages.
        const lastExpiredState = expiredStates[expiredStates.length - 1];
        lastExpiredState.lu = purgeBeforePythonTime;
        newHistory[entityId].unshift(lastExpiredState);
      }
    }
    this.combinedHistory = newHistory;
    return this.combinedHistory;
  }
}

export const subscribeHistoryStatesTimeWindow = (
  hass: HomeAssistant,
  callbackFunction: (data: HistoryStates) => void,
  hoursToShow: number,
  entityIds: string[],
  noAttributes?: boolean,
  minimalResponse = true,
  significantChangesOnly = true
): Promise<() => Promise<void>> => {
  const params = {
    type: "history/stream",
    entity_ids: entityIds,
    start_time: new Date(
      new Date().getTime() - 60 * 60 * hoursToShow * 1000
    ).toISOString(),
    minimal_response: minimalResponse,
    significant_changes_only: significantChangesOnly,
    no_attributes:
      noAttributes ??
      !entityIds.some((entityId) =>
        entityIdHistoryNeedsAttributes(hass, entityId)
      ),
  };
  const stream = new HistoryStream(hass, hoursToShow);
  return hass.connection.subscribeMessage<HistoryStreamMessage>(
    (message) => callbackFunction(stream.processMessage(message)),
    params
  );
};

const NEED_ATTRIBUTE_DOMAINS = [
  "climate",
  "humidifier",
  "input_datetime",
  "water_heater",
  "person",
  "device_tracker",
];

export const entityIdHistoryNeedsAttributes = (
  hass: HomeAssistant,
  entityId: string
) =>
  !hass.states[entityId] ||
  NEED_ATTRIBUTE_DOMAINS.includes(computeDomain(entityId));

export interface FormattedHistoryDataPoint {
  state: string;
  last_changed: number;
}

export const computeHistory = (
  hass: HomeAssistant,
  stateHistory: EntityHistoryState[],
  entityId: string,
  sensorNumericalDeviceClasses: string[]
): { data: FormattedHistoryDataPoint[], unit?: string } => {
  let localStateHistory: EntityHistoryState[] = [];

  if (stateHistory.length) {
    localStateHistory = stateHistory;
  } else if (hass.states[entityId]) {
    localStateHistory = [
      {
        s: hass.states[entityId].state,
        a: hass.states[entityId].attributes,
        lu: new Date(hass.states[entityId].last_updated).getTime() / 1000,
      },
    ];
  } else {
    return { data: [] };
  }

  const domain = computeDomain(entityId);

  const currentState = hass.states[entityId];

  let unit: string | undefined;

  const isNumeric = isNumericEntity(
    domain,
    currentState,
    sensorNumericalDeviceClasses,
    localStateHistory
  );

  if (isNumeric) {
    unit =
      currentState?.attributes.unit_of_measurement ||
      " ";
  } else {
    // @TODO: handle climate entities
    // unit = {
    //   climate: hass.config.unit_system.temperature,
    //   humidifier: "%",
    //   water_heater: hass.config.unit_system.temperature,
    // }[domain];
  }

  const data: FormattedHistoryDataPoint[] = [];
  if (isNumeric) {
    for (const state of localStateHistory) {
      data.push({
        state: state.s,
        last_changed: (state.lc && !DOMAINS_USE_LAST_UPDATED.includes(domain) ? state.lc : state.lu) * 1000,
      });
    }
  } else {
    for (const state of localStateHistory) {
      if (data.length > 0 && state.s === data[data.length - 1].state) {
        continue;
      }
  
      data.push({
        state: state.s,
        // lc (last_changed) may be omitted if its the same
        // as lu (last_updated).
        last_changed: (state.lc ? state.lc : state.lu) * 1000,
      });
    }
  }

  return { data, unit };
};

const DOMAINS_USE_LAST_UPDATED = ["climate", "humidifier", "water_heater"];

const _DOMAINS_NEED_ATTRIBUTE = [
  "climate",
  "humidifier",
  "input_datetime",
  "water_heater",
  "person",
  "device_tracker",
];