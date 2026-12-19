import {createRoot} from "react-dom/client";
import {WorkLogOperationalPage} from "../../src/runtime/modules/WorkLogOperationalPage";
import {WorkLogPeople} from "../../src/runtime/modules/WorkLogPeople";
import {FeedbackProvider} from "../../src/ui/feedback/FeedbackProvider";
import {UnsavedChangesBoundary} from "../../src/ui/foundation/useUnsavedChangesGuard";
import "../../src/app.css";
import "../../src/ui/forms.css";
import "../../src/ui/data/data-view.css";
import "../../src/ui/overlays/overlay.css";
import "../../src/ui/mobile/mobile.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css"],{eager:true});

const view=new URLSearchParams(location.search).get("view")??"hr";
const page=view==="settings"?<WorkLogPeople/>:<WorkLogOperationalPage/>;
createRoot(document.getElementById("root")!).render(<FeedbackProvider><UnsavedChangesBoundary>
 <main className="cy-shell-main" style={{maxWidth:1440,margin:"auto",paddingInline:12,paddingTop:12}}>{page}</main>
</UnsavedChangesBoundary></FeedbackProvider>);
