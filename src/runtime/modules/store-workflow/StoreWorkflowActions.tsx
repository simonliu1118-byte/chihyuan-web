import type {ReactNode} from "react";
import {RowActions} from "../../../ui/actions/RowActions";
import {IconButton} from "../../../ui/actions/IconButton";
import {Icons} from "../../../ui/actions/icons";
type Action={label:string;disabled?:boolean;onClick:()=>void};
type HistoryAction=Action&{expanded:boolean;controls:string};
/** Shared store workflow cell: edit, reversal, optional print, operation history, cancel (danger circle-cross, last). Column width: rowActionsWidth(5) with print, else rowActionsWidth(4). */
export function storeWorkflowActions({edit,cancel,back,history,beforeHistory}:{edit:Action;cancel:Action;back:Action;history:HistoryAction;beforeHistory?:ReactNode}){
 return <RowActions>
  <IconButton variant="table" icon={Icons.edit} {...edit}/>
  <IconButton variant="table" icon={Icons.back} {...back}/>
  {beforeHistory}
  <IconButton variant="table" icon={Icons.history} {...history}/>
  <IconButton variant="table" icon={Icons.cancel} tone="danger" tooltip={cancel.label} {...cancel}/>
 </RowActions>;
}
