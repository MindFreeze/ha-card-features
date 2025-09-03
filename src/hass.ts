import { computeDomain, type HomeAssistant } from "custom-card-helpers";
import type { HassEntity } from "home-assistant-js-websocket";
import type { EntityHistoryState } from "./history";

export const isComponentLoaded = (
  hass: HomeAssistant,
  component: string
): boolean => hass && hass.config.components.includes(component);

export interface SensorNumericDeviceClasses {
  numeric_device_classes: string[];
}

let sensorNumericDeviceClassesCache:
  | Promise<SensorNumericDeviceClasses>
  | undefined;

export const getSensorNumericDeviceClasses = async (
  hass: HomeAssistant
): Promise<SensorNumericDeviceClasses> => {
  if (sensorNumericDeviceClassesCache) {
    return sensorNumericDeviceClassesCache;
  }
  sensorNumericDeviceClassesCache = hass.callWS({
    type: "sensor/numeric_device_classes",
  });
  return sensorNumericDeviceClassesCache!;
};

const NUMERICAL_DOMAINS = ["counter", "input_number", "number"];

export const isNumericFromDomain = (domain: string) =>
  NUMERICAL_DOMAINS.includes(domain);

export const isNumericFromAttributes = (attributes: Record<string, any>) =>
  "unit_of_measurement" in attributes || "state_class" in attributes;

export const isNumericSensorEntity = (
  stateObj: HassEntity,
  sensorNumericalDeviceClasses: string[]
) =>
  stateObj.attributes.device_class != null &&
  sensorNumericalDeviceClasses.includes(stateObj.attributes.device_class);

export const isNumericEntity = (
  domain: string,
  currentState: HassEntity | undefined,
  sensorNumericalDeviceClasses: string[],
  stateHistory?: EntityHistoryState[]
): boolean =>
  isNumericFromDomain(domain) ||
  (currentState != null && isNumericFromAttributes(currentState.attributes)) ||
  (currentState != null &&
    domain === "sensor" &&
    isNumericSensorEntity(currentState, sensorNumericalDeviceClasses)) ||
  !stateHistory?.some((state: EntityHistoryState) =>
    Number.isNaN(Number(state.s))
  );

  export function isStateInactive(stateObj: HassEntity, state?: string): boolean {
    const domain = computeDomain(stateObj.entity_id);
    const compareState = state !== undefined ? state : stateObj?.state;
  
    // Custom cases
    switch (domain) {
      case "alarm_control_panel":
        return compareState === "disarmed";
      case "alert":
        // "on" and "off" are active, as "off" just means alert was acknowledged but is still active
        return compareState === "idle";
      case "cover":
        return compareState === "closed";
      case "device_tracker":
      case "person":
        return compareState === "not_home";
      case "lawn_mower":
        return ["mowing", "error"].includes(compareState);
      case "lock":
        return compareState === "locked";
      case "media_player":
        return compareState === "standby";
      case "vacuum":
        return !["idle", "docked", "paused"].includes(compareState);
      case "valve":
        return compareState === "closed";
      case "group":
        return !["on", "home", "open", "locked", "problem"].includes(compareState);
      case "timer":
        return compareState === "idle";
      case "camera":
        return compareState === "idle";
    }
  
    return compareState === "off";
  }
  