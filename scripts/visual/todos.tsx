import {createRoot} from "react-dom/client";
import {MyTodosPage} from "../../src/runtime/modules/MyTodosPage";
import {UnsavedChangesBoundary} from "../../src/ui/foundation/useUnsavedChangesGuard";
import "../../src/app.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css"],{eager:true});
createRoot(document.getElementById("root")!).render(<UnsavedChangesBoundary><main className="cy-shell-main" style={{maxWidth:1100,margin:"0 auto"}}><MyTodosPage/></main></UnsavedChangesBoundary>);
