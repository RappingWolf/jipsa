import {
  $,
  connect,
  error,
  refreshEvery,
  rpc,
  setListing,
  setSelected,
} from "../common.js";
import { stepBoardRefresh, stepBoardSeek, stepBoardStart } from "./index.js";
const params = new URLSearchParams(location.search);
setSelected(params.get("session"));
let ready = false,
  requestedAt = params.has("at") ? Number(params.get("at")) : null;
window.jipsa.onStepBoardSeek((at) => {
  requestedAt = at;
  if (ready) stepBoardSeek(at).catch(error);
});
async function stepBoardWindowRefresh() {
  setListing(await rpc("list"));
  await stepBoardRefresh();
  document.title = $("step-board-title").textContent;
}
(async () => {
  try {
    await connect();
    await stepBoardWindowRefresh();
    ready = true;
    if (requestedAt !== null) await stepBoardSeek(requestedAt);
    stepBoardStart();
    setInterval(() => stepBoardWindowRefresh().catch(error), refreshEvery);
  } catch (e) {
    error(e);
  }
})();
