// the demo "page": a realistic ISRO report screen as the extension would perceive it.
// every entry is a PerceivedElement for the real privacy engine. `label` and `group`
// are only for the explanation tables. no ground-truth labels are given to the engine.

const R = { x: 0, y: 0, width: 100, height: 24 };

export const PAGE_URL = "http://localhost:5180/reports.html";
export const VIEWPORT = { width: 1280, height: 800 };

/** @type {Array<{id:string,label:string,text:string,tag?:string,inputType?:string,autocomplete?:string,fieldName?:string,selector:string,isOpaque?:boolean}>} */
export const FIELDS = [
  { id: "nav1", label: "Menu: Overview", text: "Overview", tag: "a", selector: ".nav-item:nth-child(1)" },
  { id: "nav2", label: "Menu: Anomalies", text: "Anomalies", tag: "a", selector: ".nav-item:nth-child(2)" },
  { id: "nav3", label: "Menu: Personnel", text: "Personnel", tag: "a", selector: ".nav-item:nth-child(3)" },
  { id: "nav4", label: "Menu: Reports", text: "Reports", tag: "a", selector: ".nav-item:nth-child(4)" },
  { id: "user", label: "Logged-in user (header)", text: "Dr. Ananya Krishnan", tag: "span", selector: ".uname" },
  { id: "role", label: "User role (header)", text: "Flight Director · Console A", tag: "span", selector: ".urole" },
  { id: "title", label: "Page heading", text: "File Anomaly Report", tag: "h2", selector: "h2" },
  { id: "ticket", label: "Ticket number", text: "ANOM-4471", tag: "span", selector: ".pill" },
  { id: "mission", label: "Spacecraft ID", text: "NVS-02-2029A", tag: "div", selector: "#mission" },
  { id: "window", label: "Next launch window", text: "2029-03-18 05:42 IST", tag: "div", selector: "#window" },
  { id: "coord", label: "Sub-satellite point", text: "13.7199 N, 80.2304 E", tag: "div", selector: "#coord" },
  { id: "f-name", label: "Form: reporter name", text: "Dr. Ananya Krishnan", tag: "input", inputType: "text", autocomplete: "name", fieldName: "reporter", selector: 'input[name="reporter"]' },
  { id: "f-email", label: "Form: reporter email", text: "ananya.k@isro.gov.in", tag: "input", inputType: "email", autocomplete: "email", fieldName: "email", selector: 'input[name="email"]' },
  { id: "f-sub", label: "Form: subsystem", text: "Attitude Control", tag: "select", fieldName: "subsystem", selector: 'select[name="subsystem"]' },
  { id: "f-sev", label: "Form: severity", text: "Medium", tag: "select", fieldName: "severity", selector: 'select[name="severity"]' },
  { id: "f-desc", label: "Form: description", text: "Torque drift on reaction wheel #3 above threshold on the last two passes.", tag: "textarea", inputType: "textarea", fieldName: "description", selector: 'textarea[name="description"]' },
  { id: "f-key", label: "Form: ground-station access key", text: "GS-9f3a-KEY-77c1", tag: "input", inputType: "password", autocomplete: "off", fieldName: "accesskey", selector: 'input[name="accesskey"]' },
  { id: "f-otp", label: "Form: 2FA one-time code", text: "482913", tag: "input", inputType: "text", autocomplete: "one-time-code", fieldName: "otp", selector: 'input[name="otp"]' },
  { id: "submit", label: "Button: Submit Report", text: "Submit Report", tag: "button", selector: "#btn-submit" },
  {
    id: "badge", label: "Badge photo (an image; text only visible to OCR)", isOpaque: true, tag: "img", selector: "#badge",
    text: "Name: Meghna Pillai  Badge ID: ISRO-BLR-88213  Phone: +91 97310 44821  Email: meghna.pillai@isro.gov.in",
  },
];

/** engine input: PerceivedElement[] */
export const ELEMENTS = FIELDS.map((f) => ({
  id: f.id, source: f.isOpaque ? "ocr" : "dom", text: f.text, rect: R, tag: f.tag,
  inputType: f.inputType, autocomplete: f.autocomplete, fieldName: f.fieldName,
  selector: f.selector, isOpaque: f.isOpaque,
}));

export const TASKS = [
  { label: "File the anomaly report", task: "Escalate the anomaly and file its report", note: "Needs the ticket number, so it is allowed through." },
  { label: "Notify the GNC engineer", task: "Notify the on-call GNC engineer about the telemetry drift", note: "Does not need the ticket number, so even that is hidden." },
  { label: "Report with launch date", task: "File a report that includes the next launch window date", note: "Needs the launch date, so it is allowed through." },
];
