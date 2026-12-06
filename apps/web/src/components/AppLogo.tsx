/** Path of the app icon (also used by the web app manifest and phone alerts). */
const APP_ICON_SRC = "/icons/icon-192.png";

/**
 * The VendraLoop app icon as a small rounded tile, for headers. Decorative
 * (empty alt): the app name is always written next to it.
 */
export function AppLogo() {
  return (
    <img
      src={APP_ICON_SRC}
      alt=""
      width={36}
      height={36}
      className="h-9 w-9 shrink-0 rounded-lg shadow-[0_4px_12px_-4px_rgb(20_20_46/0.35)]"
    />
  );
}
