export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Prints an SVG through a hidden frame, so no pop-up window is needed. */
export function printSvg(svg) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
  frame.title = 'Star chart to print';
  frame.srcdoc = `<style>@page{size:landscape;margin:8mm}body{margin:0}svg{width:100%;height:auto}</style>${svg}`;
  frame.onload = () => {
    frame.contentWindow.onafterprint = () => frame.remove();
    frame.contentWindow.focus();
    frame.contentWindow.print();
  };
  document.body.appendChild(frame);
}

export const fileName = (planet, ext) => `exosky-${planet.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.${ext}`;
