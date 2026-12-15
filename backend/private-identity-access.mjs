const invalid = () => new TypeError("Private identity access configuration is invalid.");

export function createPrivateIdentityPolicy({ issuer, adminSubject }) {
  if (typeof issuer !== "string" || !issuer.trim() || issuer.length > 512) throw invalid();
  let parsedIssuer;
  try { parsedIssuer = new URL(issuer); } catch { throw invalid(); }
  if (parsedIssuer.protocol !== "https:" || parsedIssuer.username || parsedIssuer.password) throw invalid();
  if (typeof adminSubject !== "string" || !adminSubject.trim() || adminSubject.length > 255 || adminSubject !== adminSubject.trim()) throw invalid();
  const trustedIssuer = parsedIssuer.href;
  const trustedAdmin = adminSubject;
  return Object.freeze({
    adminSubject: trustedAdmin,
    isAdmin({ issuer: candidateIssuer, subject }) {
      return candidateIssuer === trustedIssuer && typeof subject === "string" && subject === trustedAdmin;
    },
    isAllowed({ issuer: candidateIssuer, subject }) {
      return candidateIssuer === trustedIssuer && typeof subject === "string" && subject.trim().length > 0 && subject === subject.trim() && subject.length <= 255;
    }
  });
}
