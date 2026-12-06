import { useMemo, type Ref } from "react";
import QRCode from "qrcode";
import { Box } from "lucide-react";
import { en } from "../../i18n/en";
import { ms } from "../../i18n/ms";

/** Empty border around the code, in QR squares; scanners need 4 to find the code reliably. */
const QR_QUIET_ZONE = 4;
interface QrSvgProps {
  text: string;
  label: string;
}

/**
 * Draws `text` as a QR code in plain SVG (black squares on white), from the
 * `qrcode` library's grid of squares. Medium error correction, so a slightly
 * scratched sticker still scans.
 */
export function QrSvg({ text, label }: QrSvgProps) {
  const { size, path } = useMemo(() => {
    const modules = QRCode.create(text, { errorCorrectionLevel: "M" }).modules;
    const parts: string[] = [];
    for (let row = 0; row < modules.size; row += 1) {
      for (let col = 0; col < modules.size; col += 1) {
        if (modules.get(row, col)) {
          parts.push(`M${col + QR_QUIET_ZONE} ${row + QR_QUIET_ZONE}h1v1h-1z`);
        }
      }
    }
    return { size: modules.size + QR_QUIET_ZONE * 2, path: parts.join("") };
  }, [text]);

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className="h-auto w-full"
    >
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}

interface ReportStickerProps {
  /** Lets the card enable printing once the sticker is mounted. */
  stickerRef: Ref<HTMLDivElement>;
  /** The link inside the QR code (the customer report page). */
  link: string;
  /** Spoken name of the QR picture, in the owner's language. */
  qrLabel: string;
  machineName: string;
  machineCode: string;
}

/**
 * The printable sticker: VendraLoop name, the question and instruction in
 * both English and Bahasa Melayu (any customer may scan it, whatever the
 * owner's language), the QR code, and the machine's name and number so the
 * owner sticks it on the right machine. Kept in its own file so the QR
 * library is downloaded only when an owner opens the sticker.
 */
export function ReportSticker({ stickerRef, link, qrLabel, machineName, machineCode }: ReportStickerProps) {
  return (
    <div
      ref={stickerRef}
      className="mx-auto w-full max-w-[18rem] rounded-2xl border-2 border-dashed border-slate-300 bg-white p-4 text-center text-black"
    >
      <p className="flex items-center justify-center gap-2 text-sm font-bold">
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary">
          <Box className="h-3.5 w-3.5 text-white" aria-hidden="true" />
        </span>
        {en.appName}
      </p>
      <p className="mt-2 text-base font-extrabold leading-tight">{en.reportQr.stickerTitle}</p>
      <p className="text-sm font-semibold leading-tight">{ms.reportQr.stickerTitle}</p>
      <div className="mx-auto mt-3 w-full max-w-[12rem]">
        <QrSvg text={link} label={qrLabel} />
      </div>
      <p className="mt-2 text-xs leading-snug">{en.reportQr.stickerBody}</p>
      <p className="text-xs leading-snug">{ms.reportQr.stickerBody}</p>
      <p className="mt-2 wrap-anywhere text-[0.7rem] text-slate-600">
        {machineName} · {machineCode}
      </p>
    </div>
  );
}
