/**
 * Creates the sign-out event handler.
 * Approval UI is cleared synchronously before any asynchronous auth work begins.
 */
export function createLogoutHandler({
 clearReview,
 setDisabled,
 getCsrfHeaders,
 sendLogout,
 refreshAuthStatus,
 onFailure
}={}) {
 for(const [name,callback] of Object.entries({clearReview,setDisabled,getCsrfHeaders,sendLogout,refreshAuthStatus,onFailure})) {
  if(typeof callback!=="function")throw new TypeError(name+" callback is required.");
 }
 return async function handleLogout() {
  clearReview();
  setDisabled(true);
  try {
   const headers=await getCsrfHeaders();
   await sendLogout(headers);
   await refreshAuthStatus();
  } catch {
   onFailure();
  } finally {
   setDisabled(false);
  }
 };
}
