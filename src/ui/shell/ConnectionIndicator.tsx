import { useConnectionDown } from "../../auth/connection-status";
import { Icons } from "../actions/icons";

/** Header icon beside the bell while the background check is failing; disappears by itself once a retry succeeds. */
export function ConnectionIndicator() {
  const down = useConnectionDown();
  if (!down) return null;
  return <span className="cy-connection-indicator" role="status" title="連線異常，系統正在自動重試">{Icons.wifiOff}<span className="cy-connection-indicator-text">連線異常</span></span>;
}
