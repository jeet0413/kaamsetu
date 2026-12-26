import QRCode from "qrcode";

/** Renders text as an SVG QR code. The SVG is produced by the qrcode library from our own string, not from user markup. */
export async function Qr({ value, label }: { value: string; label: string }) {
  const svg = await QRCode.toString(value, { type: "svg", margin: 1, width: 200 });
  return <div role="img" aria-label={label} className="mx-auto w-48" dangerouslySetInnerHTML={{ __html: svg }} />;
}
