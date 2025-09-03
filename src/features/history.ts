import { computeDomain, fireEvent, HomeAssistant } from "custom-card-helpers";
import type { HassEntity } from "home-assistant-js-websocket";
import { css, html, LitElement, nothing, svg } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  getSensorNumericDeviceClasses,
  isComponentLoaded,
  isStateInactive,
} from "../hass";
import {
  computeHistory,
  FormattedHistoryDataPoint,
  subscribeHistoryStatesTimeWindow,
} from "../history";
import { downSampleLineData } from "../utils/down-sample";
import { GRAPH_COLORS } from "../colors";

interface PapayaHistoryFeatureConfig {
  type: string;
  hours_to_show: number;
}

@customElement("papaya-history-feature")
class PapayaHistoryFeature extends LitElement {
  static getStubConfig() {
    return {
      type: "custom:papaya-history-feature",
      hours_to_show: 24,
    };
  }

  public hass!: HomeAssistant;

  @property({ attribute: false }) public stateObj?: HassEntity;

  @state() private _config?: PapayaHistoryFeatureConfig;

  @state() private _stateHistory?: FormattedHistoryDataPoint[];

  @state() private _unit?: string;

  private _interval?: number;

  private _unsubHistory?: () => void;

  private _availableColors: string[] = [...GRAPH_COLORS];

  private _colors: Record<string, string> = {};

  setConfig(config: PapayaHistoryFeatureConfig) {
    if (!config) {
      throw new Error("Invalid configuration");
    }
    this._config = config;
  }

  public async connectedCallback() {
    super.connectedCallback();
    this._unsubHistory = await this._subscribeHistory();
    // redraw the graph every minute to update the time axis
    clearInterval(this._interval);
    this._interval = window.setInterval(() => this.requestUpdate(), 1000 * 60);
  }

  public disconnectedCallback() {
    super.disconnectedCallback();
    clearInterval(this._interval);
    if (this._unsubHistory) {
      this._unsubHistory();
      this._unsubHistory = undefined;
    }
  }

  render() {
    if (!this._config || !this.hass || !this.stateObj || !this._stateHistory) {
      return null;
    }

    const width = this.clientWidth;
    const height = this.clientHeight;
    if (this._unit) {
      // line
      const { points, yAxisOrigin, yAxisOriginValue } =
        this._generateLinePoints(this._stateHistory);
      const { paths, filledPaths } = this._getLinePaths(points, yAxisOrigin);
      const [y1, y2] = yAxisOrigin === height ? [0, 1] : [1, 0];

      return html`
        <div class="line" @click=${this._handleClick}>
          ${svg`<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
            ${paths.map(
              (path) =>
                svg`<path d="${path}" stroke="var(--feature-color)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" fill="none" opacity="0.8" />`
            )}
            ${filledPaths.map(
              (path, index) =>
                svg`
                <linearGradient id="gradient${index}" x1="0" y1="${y1}" x2="0" y2="${y2}">
              <stop offset="0%" stop-color="var(--feature-color)" stop-opacity="0.15"></stop>
              ${
                yAxisOriginValue !== 0
                  ? svg` <stop offset="70%" stop-color="var(--feature-color)" stop-opacity="0.1"></stop>
              <stop offset="100%" stop-color="var(--feature-color)" stop-opacity="0"}></stop>`
                  : nothing
              }
            </linearGradient>
            <path d="${path}" stroke="none" stroke-linecap="round" fill="url(#gradient${index})" />`
            )}
              </svg>`}
        </div>
      `;
    }
    // timeline
    const ranges = this._generateTimelineRanges(this._stateHistory);
    return html`
      <div class="timeline" @click=${this._handleClick}>
        ${svg`<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
          <g>
              ${ranges.map((r) => svg`<rect x="${r.startX}" y="0" width="${r.endX - r.startX}" height="${height}" fill="${r.color}" />`)}
          </g>
          </svg>`}
      </div>
    `;
  }

  private _handleClick() {
    // open more info dialog to show more detailed history
    fireEvent(this, "hass-more-info", { entityId: this.stateObj!.entity_id! });
  }

  private async _subscribeHistory(): Promise<() => Promise<void>> {
    if (
      !isComponentLoaded(this.hass!, "history") ||
      !this._config ||
      !this.stateObj
    ) {
      return () => Promise.resolve();
    }

    const { numeric_device_classes: sensorNumericDeviceClasses } =
      await getSensorNumericDeviceClasses(this.hass!);

    return subscribeHistoryStatesTimeWindow(
      this.hass!,
      (historyStates) => {
        const { data, unit } = computeHistory(
          this.hass!,
          historyStates[this.stateObj!.entity_id!],
          this.stateObj!.entity_id!,
          sensorNumericDeviceClasses
        );
        this._stateHistory = data;
        this._unit = unit;
      },
      this._config!.hours_to_show ?? 24,
      [this.stateObj!.entity_id!]
    );
  }

  private _generateLinePoints(line: FormattedHistoryDataPoint[]): {
    points: { x: number; y: number }[];
    yAxisOrigin: number;
    yAxisOriginValue: number;
  } {
    const width = this.clientWidth;
    const height = this.clientHeight;
    let yAxisOrigin = height;
    let yAxisOriginValue = 0;
    let minY = Number(line[0].state);
    let maxY = Number(line[0].state);
    const minX = line[0].last_changed;
    const maxX = Date.now();
    line.forEach((stateData) => {
      const stateValue = Number(stateData.state);
      if (stateValue < minY) {
        minY = stateValue;
      } else if (stateValue > maxY) {
        maxY = stateValue;
      }
    });
    const rangeY = maxY - minY || minY * 0.1;
    const sampledData = downSampleLineData(
      line.map((stateData) => [
        stateData.last_changed,
        Number(stateData.state),
      ]),
      width,
      minX,
      maxX
    );
    if (maxY < 0) {
      // all values are negative
      // add margin
      maxY += rangeY * 0.1;
      maxY = Math.min(0, maxY);
      yAxisOrigin = 0;
      yAxisOriginValue = maxY;
    } else if (minY < 0) {
      // some values are negative
      yAxisOrigin = (maxY / (maxY - minY || 1)) * height;
    } else {
      // all values are positive
      // add margin
      minY -= rangeY * 0.1;
      minY = Math.max(0, minY);
      yAxisOriginValue = minY;
    }
    const yDenom = maxY - minY || 1;
    const xDenom = maxX - minX || 1;
    const points = sampledData!.map((point) => {
      const x = ((point![0] - minX) / xDenom) * width;
      const y = height - ((Number(point![1]) - minY) / yDenom) * height;
      return { x, y };
    });
    points.push({ x: width, y: points[points.length - 1].y });
    return { points, yAxisOrigin, yAxisOriginValue };
  }

  private _generateTimelineRanges(timeline: FormattedHistoryDataPoint[]) {
    if (timeline.length === 0) {
      return [];
    }
    const width = this.clientWidth;
    const minX = timeline[0].last_changed;
    const maxX = Date.now();
    let prevEndX = 0;
    let prevStateColor = "";
    const ranges = timeline.map((t) => {
      const x = ((t.last_changed - minX) / (maxX - minX)) * width;
      const range = {
        startX: prevEndX,
        endX: x,
        color: prevStateColor,
      };
      prevStateColor = this._computeTimelineColor(t.state);
      prevEndX = x;
      return range;
    });
    ranges.push({
      startX: prevEndX,
      endX: width,
      color: prevStateColor,
    });
    return ranges;
  }

  private _getLinePaths(
    points: { x: number; y: number }[],
    yAxisOrigin: number
  ) {
    const paths: string[] = [];
    const filledPaths: string[] = [];
    if (!points.length) {
      return { paths, filledPaths };
    }
    // path can interupted by missing data, so we need to split the path into segments
    const pathSegments: { x: number; y: number }[][] = [[]];
    points.forEach((point) => {
      if (!isNaN(point.y)) {
        pathSegments[pathSegments.length - 1].push(point);
      } else if (pathSegments[pathSegments.length - 1].length > 0) {
        pathSegments.push([]);
      }
    });

    pathSegments.forEach((pathPoints) => {
      // create a smoothed path
      let next: { x: number; y: number };
      let path = "";
      let last = pathPoints[0];

      path += `M ${last.x},${last.y}`;

      pathPoints.forEach((coord) => {
        next = coord;
        path += ` ${(next.x + last.x) / 2},${(next.y + last.y) / 2}`;
        path += ` Q${next.x},${next.y}`;
        last = next;
      });

      path += ` ${next!.x},${next!.y}`;
      paths.push(path);
      filledPaths.push(
        path +
          ` L ${next!.x},${yAxisOrigin} L ${pathPoints[0].x},${yAxisOrigin} Z`
      );
    });

    return { paths, filledPaths };
  }

  private _computeTimelineColor(state: string): string {
    const domain = computeDomain(this.stateObj!.entity_id!);
    if (!state || state === "unavailable") {
      return "var(--history-unavailable-color)";
    } else if (state === "unknown") {
      return "var(--history-unknown-color)";
    } else if (isStateInactive(this.stateObj!, state)) {
      return "var(--state-inactive-color)";
    } else if (domain === "binary_sensor") {
      return "var(--state-active-color)";
    }
    if (!this._colors[state]) {
      const newColor =
        this._availableColors.shift() ||
        `#${Math.floor(Math.random() * 16777215).toString(16)}`;
      this._colors[state] =
        `var(--graph-color-${Object.keys(this._colors).length + 1}, ${newColor})`;
    }
    return this._colors[state];
  }

  static styles = css`
    :host {
      display: block;
      width: 100%;
      height: var(--feature-height);
    }
    :host > div {
      width: 100%;
      height: 100%;
      cursor: pointer;
    }
    .line {
      border-radius: calc(var(--feature-border-radius) / 2);
      overflow: hidden;
    }
    .timeline {
      border-radius: var(--feature-border-radius);
      overflow: hidden;
    }
  `;
}

export default PapayaHistoryFeature;

window.customCardFeatures = window.customCardFeatures || [];
window.customCardFeatures.push({
  type: "papaya-history-feature",
  name: "Papaya History Feature",
  supported: () => true, // Optional
  configurable: true, // Optional - defaults to false
});
