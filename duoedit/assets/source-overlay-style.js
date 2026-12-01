// Annotation styling from the supplied video-results overlays.
// Coordinates and stroke widths are expressed in source-video pixels.
window.DUOEDIT_OVERLAY_STYLE = {
  tones: {
    gray: { stroke: "#969696", under: "#CFCFCF", badge: "#969696", digit: "#FFFFFF" },
    cyan: { stroke: "#00FFFF", under: "#101820", badge: "#00FFFF", digit: "#101820" },
    magenta: { stroke: "#FF3BFF", under: "#101820", badge: "#FF3BFF", digit: "#FFFFFF" },
    orange: { stroke: "#FF8C00", under: "#865100", badge: "#FF8C00", digit: "#FFFFFF" },
    green: { stroke: "#5CFF3B", under: "#101820", badge: "#5CFF3B", digit: "#101820" }
  },
  mask: { fill: "#969696", opacity: 0.30, edge: "#CFCFCF", edgeWidth: 2, halo: "#FFFFFF", haloWidth: 1 },
  box: { width: 3.96, underWidth: 6.16, dash: [12.29, 7.02] },
  badge: {
    radius: 15, ring: "#FFFFFF", ringWidth: 2.5, rim: "#000000", rimOpacity: 0.45,
    rimWidth: 2.5, fontSize: 18.75,
    font: "'DejaVu Sans', Verdana, 'Helvetica Neue', Arial, sans-serif"
  }
};
