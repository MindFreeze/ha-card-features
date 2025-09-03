import { css, html, LitElement, nothing, svg } from "lit";
import { customElement, property, state } from "lit/decorators.js";

const supportsPapayaBarGaugeFeature = () => true;

@customElement("papaya-bar-gauge-feature")
class PapayaBarGaugeFeature extends LitElement
{
}

export default PapayaBarGaugeFeature;

window.customCardFeatures = window.customCardFeatures || [];
window.customCardFeatures.push({
  type: "papaya-bar-gauge-feature",
  name: "Papaya Bar Gauge Feature",
  supported: supportsPapayaBarGaugeFeature, // Optional
  configurable: true, // Optional - defaults to false
});