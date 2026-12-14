const invalid = () => new TypeError("Private identity access configuration is invalid.");

// Subject values stay server-side and are never returned in diagnostics.
export function createPrivateIdentityPolicy({ issuer, allowedSubjectsJson, adminSubject }) {
  if (typeof issuer !== "string" || !issuer.trim() || issuer.length > 512) throw invalid();
  let parsedIssuer;
  try { parsedIssuer = new URL(issuer); } catch { throw invalid(); }
  if (parsedIssuer.protocol !== "https:" || parsedIssuer.username || parsedIssuer.password) throw invalid();
  if (typeof allowedSubjectsJson !== "string" || !allowedSubjectsJson.trim() || typeof adminSubject !== "string" || !adminSubject.trim() || adminSubject.length > 255) throw invalid();
  let subjects;
  try { subjects = JSON.parse(allowedSubjectsJson); } catch { throw invalid(); }
  if (!Array.isArray(subjects) || subjects.length !== 3 || subjects.some(value => typeof value !== "string" || !value.trim() || value !== value.trim() || value.length > 255) || new Set(subjects).size !== 3 || !subjects.includes(adminSubject.trim())) throw invalid();
  const allowed = new Set(subjects);
  const trustedIssuer = parsedIssuer.href;
  const trustedAdmin = adminSubject.trim();
  const slots = Object.freeze(subjects.map(subject => Object.freeze({ authSubject: trustedIssuer + "|" + subject, role: subject === trustedAdmin ? "admin" : "member", label: subject === trustedAdmin ? "Admin" : "Member " + (subjects.filter(value => value !== trustedAdmin).indexOf(subject) + 1) })));
  return Object.freeze({ adminSubject: trustedAdmin, memberCount: 2, getDashboardSlots() { return slots; }, isAllowed({ issuer: candidateIssuer, subject }) { return candidateIssuer === trustedIssuer && typeof subject === "string" && allowed.has(subject); } });
}
