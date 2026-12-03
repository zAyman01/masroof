export const INTRO_KEY = "masroof-intro-seen";

/**
 * Runs before first paint so repeat visits or language switches in the same browser tab skip
 * the cover intro without flashing, while `?intro=1` clears the flag so it replays cleanly.
 */
export const INTRO_INIT_SCRIPT = `(function(){try{if(new URLSearchParams(window.location.search).get("intro")==="1"){sessionStorage.removeItem("${INTRO_KEY}");return;}if(sessionStorage.getItem("${INTRO_KEY}")==="1"){document.documentElement.dataset.introSeen="1";}}catch(e){}})()`;
