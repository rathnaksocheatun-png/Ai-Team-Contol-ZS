(() => {
  const translations = {
    "MULTI-AGENT WORKSPACE":"កន្លែងធ្វើការជាមួយ AI ច្រើន",
    "One task. ":"កិច្ចការមួយ។ ",
    "Five AI minds.":"AI ៥ ជំនាញ។",
    "Coordinate, review and build with clear human control at every critical step.":"សម្របសម្រួល ពិនិត្យ និងបង្កើត ដោយរក្សាការគ្រប់គ្រងរបស់មនុស្សនៅគ្រប់ជំហានសំខាន់ៗ។",
    "Build":"បង្កើត",
    "Design Slide":"រចនាស្លាយ",
    "Train AI":"បណ្ដុះបណ្ដាល AI",
    "01 / TARGET":"០១ / គោលដៅ",
    "Choose GitHub destination":"ជ្រើសរើសគោលដៅ GitHub",
    "Manual selection":"ជ្រើសរើសដោយដៃ",
    "GitHub account":"គណនី GitHub",
    "Connect GitHub first":"ភ្ជាប់ GitHub ជាមុន",
    "Repository":"ឃ្លាំងកូដ",
    "Select a GitHub account first":"ជ្រើសរើសគណនី GitHub ជាមុន",
    "Connect a GitHub account, then choose one of its accessible repositories for each task. You can link additional GitHub accounts to the same workspace.":"ភ្ជាប់គណនី GitHub រួចជ្រើសរើសឃ្លាំងកូដដែលអាចចូលប្រើបានសម្រាប់កិច្ចការនីមួយៗ។ អ្នកអាចភ្ជាប់គណនី GitHub បន្ថែមទៅកន្លែងធ្វើការដដែល។",
    "02 / INSTRUCTIONS":"០២ / សេចក្ដីណែនាំ",
    "What should the team build?":"តើអ្នកចង់ឱ្យក្រុមបង្កើតអ្វី?",
    "Build workflow":"លំហូរការងារបង្កើត",
    "Task description":"ការពិពណ៌នាកិច្ចការ",
    "I approve submitting this task to the private queue for planning.":"ខ្ញុំយល់ព្រមដាក់កិច្ចការនេះទៅក្នុងជួរការងារឯកជន ដើម្បីរៀបចំផែនការ។",
    "Queue task ":"ដាក់កិច្ចការចូលជួរ ",
    "Clear form":"សម្អាតទម្រង់",
    "Ready. No AI jobs or GitHub operations are running.":"រួចរាល់។ មិនមានការងារ AI ឬប្រតិបត្តិការ GitHub កំពុងដំណើរការទេ។",
    "03 / TASK QUEUE":"០៣ / ជួរកិច្ចការ",
    "Recent tasks":"កិច្ចការថ្មីៗ",
    "Persistent history":"ប្រវត្តិដែលរក្សាទុក",
    "Sign in and configure PostgreSQL to save tasks.":"ចូលគណនី និងកំណត់ PostgreSQL ដើម្បីរក្សាទុកកិច្ចការ។",
    "03 / AI SQUAD":"០៣ / ក្រុម AI",
    "Five specialists":"អ្នកជំនាញ ៥ រូប",
    "Adapters pending":"រង់ចាំការភ្ជាប់",
    "Coordinator":"អ្នកសម្របសម្រួល",
    "Architecture & security":"ស្ថាបត្យកម្ម និងសុវត្ថិភាព",
    "Research & analysis":"ស្រាវជ្រាវ និងវិភាគ",
    "Code & debugging":"សរសេរកូដ និងដោះស្រាយកំហុស",
    "Independent review":"ពិនិត្យដោយឯករាជ្យ",
    "Not connected":"មិនទាន់ភ្ជាប់",
    "Provider status is read from the backend. No API keys are requested or exposed in this preview.":"ស្ថានភាពអ្នកផ្ដល់សេវា AI ត្រូវបានអានពី Backend។ កំណែបង្ហាញនេះមិនស្នើសុំ ឬបង្ហាញ API Key ទេ។",
    "SAFETY GATE":"ច្រកសុវត្ថិភាព",
    "Human control stays on.":"ការគ្រប់គ្រងដោយមនុស្សនៅតែបើក។",
    "Plan approval before execution":"អនុម័តផែនការមុនពេលអនុវត្ត",
    "Explicit account and repository":"បញ្ជាក់គណនី និងឃ្លាំងកូដ",
    "Pull request only":"ប្រើ Pull Request ប៉ុណ្ណោះ",
    "No automatic merge or deployment":"មិនបញ្ចូលកូដ ឬដាក់ឱ្យដំណើរការដោយស្វ័យប្រវត្តិ",
    "DESIGN WORKFLOW":"លំហូរការងាររចនា",
    "Redesign a slide deck":"រចនាស្លាយឡើងវិញ",
    "Upload a PDF or presentation and describe the visual direction. File processing is not connected yet; this panel is a UI preview only.":"បង្ហោះ PDF ឬឯកសារបទបង្ហាញ ហើយពិពណ៌នាទិសដៅរចនា។ ការដំណើរការឯកសារមិនទាន់ភ្ជាប់ទេ។ ផ្ទាំងនេះជាកំណែបង្ហាញ UI ប៉ុណ្ណោះ។",
    "Presentation file":"ឯកសារបទបង្ហាញ",
    "Design instructions":"សេចក្ដីណែនាំរចនា",
    "Slide upload and rendering are not enabled yet.":"ការបង្ហោះ និងបង្ហាញស្លាយមិនទាន់ដំណើរការទេ។",
    "PERSONAL KNOWLEDGE":"ចំណេះដឹងផ្ទាល់ខ្លួន",
    "Train your AI workspace":"បណ្ដុះបណ្ដាល AI របស់អ្នក",
    "Personal training content will be private to its owner. Admin-only training content will never be exposed to normal users. Your personal notes are stored privately and are visible only to your signed-in account.":"មាតិកាបណ្ដុះបណ្ដាលផ្ទាល់ខ្លួននឹងជាឯកជនរបស់ម្ចាស់វា។ មាតិកាសម្រាប់ Admin ប៉ុណ្ណោះ នឹងមិនបង្ហាញដល់អ្នកប្រើធម្មតាទេ។ កំណត់ចំណាំផ្ទាល់ខ្លួនរបស់អ្នកត្រូវបានរក្សាទុកជាឯកជន ហើយអាចមើលឃើញតែគណនីដែលបានចូលប៉ុណ្ណោះ។",
    "Note title":"ចំណងជើងកំណត់ចំណាំ",
    "Private notes":"កំណត់ចំណាំឯកជន",
    "Save private note":"រក្សាទុកកំណត់ចំណាំឯកជន",
    "Private notes are available after GitHub sign-in and PostgreSQL setup.":"កំណត់ចំណាំឯកជនអាចប្រើបានក្រោយពេលចូល GitHub និងរៀបចំ PostgreSQL។",
    "Secure preview · No execution · No deployment":"កំណែបង្ហាញមានសុវត្ថិភាព · មិនអនុវត្តកូដ · មិន Deploy",
    "Connect GitHub":"ភ្ជាប់ GitHub",
    "Link another account":"ភ្ជាប់គណនីមួយទៀត",
    "Sign out":"ចាកចេញ",
    "Checking backend…":"កំពុងពិនិត្យ Backend…",
    "Backend online · PostgreSQL ready":"Backend ដំណើរការ · PostgreSQL រួចរាល់",
    "Backend online · preview mode":"Backend ដំណើរការ · របៀបសាកល្បង",
    "Backend not connected":"មិនទាន់ភ្ជាប់ Backend",
    "Choose a GitHub account":"ជ្រើសរើសគណនី GitHub",
    "Loading repositories…":"កំពុងផ្ទុកឃ្លាំងកូដ…",
    "Choose a repository":"ជ្រើសរើសឃ្លាំងកូដ",
    "No accessible repositories":"មិនមានឃ្លាំងកូដដែលអាចចូលប្រើបាន",
    "Repository list unavailable":"មិនអាចបង្ហាញបញ្ជីឃ្លាំងកូដបានទេ",
    "Paste API key":"បញ្ចូល API Key",
    "Save key":"រក្សាទុក Key",
    "Remove":"លុបចេញ",
    "Key saved · execution off":"បានរក្សាទុក Key · មិនទាន់បើកការអនុវត្ត",
    "Sign in to view your private task queue.":"ចូលគណនីដើម្បីមើលជួរកិច្ចការឯកជន។",
    "No queued tasks yet.":"មិនទាន់មានកិច្ចការក្នុងជួរទេ។",
    "Cancel":"បោះបង់",
    "Task cancelled.":"បានបោះបង់កិច្ចការ។",
    "Sign in to use private training notes.":"ចូលគណនីដើម្បីប្រើកំណត់ចំណាំបណ្ដុះបណ្ដាលឯកជន។",
    "No private notes yet.":"មិនទាន់មានកំណត់ចំណាំឯកជនទេ។",
    "Delete":"លុប",
    "Sign in first.":"សូមចូលគណនីជាមុន។",
    "Enter a title and private note content.":"សូមបញ្ចូលចំណងជើង និងខ្លឹមសារកំណត់ចំណាំឯកជន។",
    "GitHub account connected successfully.":"បានភ្ជាប់គណនី GitHub ដោយជោគជ័យ។",
    "GitHub sign-in failed. Check App configuration and try again.":"ការចូល GitHub បរាជ័យ។ សូមពិនិត្យការកំណត់ App ហើយសាកល្បងម្ដងទៀត។",
    "GitHub authorization was cancelled.":"ការអនុញ្ញាត GitHub ត្រូវបានបោះបង់។",
    "Connect and select a GitHub account first.":"សូមភ្ជាប់ និងជ្រើសរើសគណនី GitHub ជាមុន។",
    "Select an accessible repository first.":"សូមជ្រើសរើសឃ្លាំងកូដដែលអាចចូលប្រើបានជាមុន។",
    "Describe the task first.":"សូមពិពណ៌នាកិច្ចការជាមុន។",
    "Approve adding this task to the private queue first.":"សូមអនុម័តការដាក់កិច្ចការនេះក្នុងជួរឯកជនជាមុន។",
    "Validating request with the backend…":"កំពុងផ្ទៀងផ្ទាត់សំណើជាមួយ Backend…",
    "Task form cleared. Saved tasks remain in your queue.":"បានសម្អាតទម្រង់កិច្ចការ។ កិច្ចការដែលបានរក្សាទុកនៅតែមានក្នុងជួររបស់អ្នក។",
    "Task saved to the private queue.":"បានរក្សាទុកកិច្ចការក្នុងជួរឯកជន។",
    "Provider execution remains disabled pending cost controls.":"ការអនុវត្តតាម Provider នៅតែបិទ រង់ចាំការគ្រប់គ្រងចំណាយ។",
    "Remove key":"លុប Key",
    "English":"English",
    "ខ្មែរ":"ខ្មែរ"
  };
  const reverse = new Map(Object.entries(translations).map(([en, km]) => [km, en]));
  // Storage access can throw in restricted browser contexts; language switching
  // must still work for the current page even when persistence is unavailable.
  function readSavedLanguage() {
    try { return localStorage.getItem("atcc-language") === "km" ? "km" : "en"; }
    catch { return "en"; }
  }
  function saveLanguage(value) {
    try { localStorage.setItem("atcc-language", value); } catch { /* session-only */ }
  }

  let language = readSavedLanguage();
  const original = new WeakMap();
  const attributeState = new WeakMap();

  function translated(value) {
    const base = reverse.get(value) || value;
    return language === "km" ? (translations[base] || base) : base;
  }

  function translateNode(node) {
    if (!node || node.nodeType !== Node.TEXT_NODE) return;
    const raw = node.nodeValue || "";
    const trimmed = raw.trim();
    if (!trimmed) return;
    const leading = raw.match(/^\\s*/)?.[0] || "";
    const trailing = raw.match(/\\s*$/)?.[0] || "";
    let state = original.get(node);
    // If another script changed this node since our last translation, treat
    // that new text as the source instead of restoring stale cached text.
    if (!state) {
      state = { base: reverse.get(trimmed) || trimmed, last: trimmed };
      original.set(node, state);
    } else if (trimmed !== state.last) {
      state.base = reverse.get(trimmed) || trimmed;
      state.last = trimmed;
    }
    const next = language === "km" ? (translations[state.base] || state.base) : state.base;
    const output = leading + next + trailing;
    if (node.nodeValue !== output) node.nodeValue = output;
    state.last = next;
  }

  function translateAttribute(element, attribute) {
    if (!element.hasAttribute(attribute)) return;
    let state = attributeState.get(element);
    if (!state) { state = {}; attributeState.set(element, state); }
    const current = element.getAttribute(attribute) || "";
    let item = state[attribute];
    if (!item) item = state[attribute] = { base: reverse.get(current) || current, last: current };
    else if (current !== item.last) {
      item.base = reverse.get(current) || current;
      item.last = current;
    }
    const next = language === "km" ? (translations[item.base] || item.base) : item.base;
    if (current !== next) element.setAttribute(attribute, next);
    item.last = next;
  }

  function apply(root = document.body) {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) translateNode(node);
    if (root.nodeType === Node.ELEMENT_NODE) {
      const candidates = [];
      if (root.matches?.("input[placeholder],textarea[placeholder],button[aria-label],label[aria-label]")) candidates.push(root);
      candidates.push(...(root.querySelectorAll?.("input[placeholder],textarea[placeholder],button[aria-label],label[aria-label]") || []));
      for (const element of candidates) {
        translateAttribute(element, "placeholder");
        translateAttribute(element, "aria-label");
      }
    }
    document.documentElement.lang = language === "km" ? "km" : "en";
    document.getElementById("lang-en")?.classList.toggle("active", language === "en");
    document.getElementById("lang-km")?.classList.toggle("active", language === "km");
    document.getElementById("lang-en")?.setAttribute("aria-pressed", String(language === "en"));
    document.getElementById("lang-km")?.setAttribute("aria-pressed", String(language === "km"));
  }

  function setLanguage(next) {
    if (next !== "en" && next !== "km") return;
    language = next;
    saveLanguage(language);
    apply();
  }

  // Bind controls before touching optional browser storage.
  document.getElementById("lang-en")?.addEventListener("click", () => setLanguage("en"));
  document.getElementById("lang-km")?.addEventListener("click", () => setLanguage("km"));

  apply();
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === "characterData") translateNode(record.target);
      for (const added of record.addedNodes) {
        if (added.nodeType === Node.TEXT_NODE) translateNode(added);
        else if (added.nodeType === Node.ELEMENT_NODE) apply(added);
      }
      if (record.type === "attributes" && record.target.nodeType === Node.ELEMENT_NODE) {
        translateAttribute(record.target, record.attributeName);
      }
    }
  });
  observer.observe(document.body, {
    subtree: true, childList: true, characterData: true,
    attributes: true, attributeFilter: ["placeholder", "aria-label"]
  });
})();