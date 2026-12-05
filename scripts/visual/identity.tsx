import {StrictMode} from "react";
import {createRoot} from "react-dom/client";
import {SharedIdentityPage} from "../../src/identity/SharedIdentityPage";
import {UnsavedChangesBoundary} from "../../src/ui/foundation/useUnsavedChangesGuard";
import {FeedbackProvider} from "../../src/ui/feedback/FeedbackProvider";
import "../../src/app.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css"],{eager:true});
import "../../src/ui/forms.css";
import "../../src/ui/data/data-view.css";
import "../../src/ui/overlays/overlay.css";
import "../../src/ui/mobile/mobile.css";
import "../../src/ui/feedback/toast.css";
/** Isolated 帳號與權限 harness: every API call is mocked by identity-capture.mjs. */
const session={user:{employeeId:"E1",employeeNo:"3001",displayName:"劉建昌",workspaceId:"W",workspaceRole:"SUPER_ADMIN" as const,isIdentityAdmin:true,emailVerified:true,email:"boss@example.test",isWorkspaceSuperAdmin:true}};
const wide=window.innerWidth>820;
// Same content width as the real shell: 216px sidebar, 20px gutters.
createRoot(document.getElementById("root")!).render(<StrictMode><FeedbackProvider><UnsavedChangesBoundary>
 <main style={{marginLeft:wide?216:0,padding:wide?"16px 20px 32px":"12px 14px 28px",minWidth:0}}><SharedIdentityPage session={session}/></main>
</UnsavedChangesBoundary></FeedbackProvider></StrictMode>);
