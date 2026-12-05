import type {ReactNode} from "react";
import {RowActions,RowTextButton} from "../../../ui/actions/RowActions";
import {IconButton} from "../../../ui/actions/IconButton";
import {Icons} from "../../../ui/actions/icons";
type Action={label:string;disabled?:boolean;onClick:()=>void};
type HistoryAction=Action&{expanded:boolean;controls:string};
/** Shared store workflow cell: edit, reversal, optional print, operation history icons, then the 取消 text button last. Column width: rowActionsWidth(icons,1). */
export function storeWorkflowActions({edit,cancel,back,history,beforeHistory}:{edit:Action;cancel:Action;back:Action;history:HistoryAction;beforeHistory?:ReactNode}){
 return <RowActions>
  <IconButton variant="table" icon={Icons.edit} {...edit}/>
  <IconButton variant="table" icon={Icons.back} {...back}/>
  {beforeHistory}
  <IconButton variant="table" icon={Icons.history} {...history}/>
  <RowTextButton text={cancel.label} {...cancel}/>
 </RowActions>;
}
