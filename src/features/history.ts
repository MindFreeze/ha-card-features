import { css, html, LitElement, nothing, svg } from "lit";
import { customElement, property, state } from "lit/decorators.js";

const supportsPapayaHistoryFeature = () => true;

@customElement("papaya-history-feature")
class PapayaHistoryFeature extends LitElement
{
}

export default PapayaHistoryFeature;

window.customCardFeatures = window.customCardFeatures || [];
window.customCardFeatures.push({
  type: "papaya-history-feature",
  name: "Papaya History Feature",
  supported: supportsPapayaHistoryFeature, // Optional
  configurable: true, // Optional - defaults to false
});