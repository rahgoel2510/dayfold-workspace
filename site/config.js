// Public settings for the Dayfold website. Nothing here is secret: AdSense ids are public by design.
// While adsenseClient is empty the page shows labelled ad placeholders and loads no ad code.
window.DAYFOLD_SITE = {
  // Your Google AdSense publisher id, for example "ca-pub-1234567890123456".
  adsenseClient: "",

  // One ad unit id per slot (AdSense > Ads > By ad unit), for example "1234567890".
  slots: { top: "", middle: "", footer: "" },

  // Prices shown in the Pro cards, for example "$19 / year" and "$49 once".
  // Leave empty to show "Launching soon".
  prices: { yearly: "", lifetime: "" },

  // true hides every ad. A Pro supporter's browser can also store dayfold.adfree = "1".
  adFree: false,
};
