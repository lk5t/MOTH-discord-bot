"use client";
import { useEffect, useState } from "react";
import { useGuild } from "@/components/guild";
import { api, useApi } from "@/components/hooks";
import { Button, Card, Chip, Progress, useConfirm, useToast } from "@/components/ui";

type Job = {
  id:string; roleId:string; name:string; verified:boolean; channels:number;
  state:"scanning"|"ready"|"running"|"stopping"|"cancelled"|"done"|"failed";
  total:number; existing:number; bots:number; added:number; skipped:number; failed:number; error?:string;
};
const labels={scanning:"Counting members…",ready:"Preview",running:"Assigning role…",stopping:"Stopping…",cancelled:"Stopped",done:"Finished",failed:"Interrupted"};

export function BulkRole() {
  const {guildId,roles,refreshDiscord}=useGuild();
  const confirm=useConfirm();
  const toast=useToast();
  const url=`/api/guilds/${guildId}/bulk-role`;
  const [poll,setPoll]=useState(false);
  const [choice,setChoice]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const status=useApi<{job:Job|null}>(url,{refreshMs:poll?2000:0});
  const job=status.data?.job;
  const active=!!job && ["scanning","running","stopping"].includes(job.state);
  const selected=active?job.roleId:choice??job?.roleId??"";
  const available=roles.filter(r=>!r.managed && !r.everyone && r.editable);
  useEffect(()=>{setPoll(active);},[active]);
  useEffect(()=>{
    if (job && ["done","failed","cancelled"].includes(job.state)) refreshDiscord();
  },[job?.state]);
  const processed=job?job.added+job.skipped+job.failed:0;
  async function send(action:"preview"|"apply"|"stop") {
    if (action==="apply" && (!job || !await confirm({
      title:`Give @${job.name} to ${job.total.toLocaleString()} members?`,
      body:`This adds the role to the people counted in the preview. Existing roles stay in place. ${job.verified?"This grants verified access without completing verification. ":""}Stopping will not undo assignments already made.`,
      confirm:"Give role",danger:true,
    }))) return;
    setBusy(true);
    try {
      const data=await api<{job:Job|null}>(url,{body:{action,roleId:selected,id:action==="preview"?undefined:job?.id}});
      status.setData(data);
      setChoice(null);
      await status.reload();
    } catch(e) { toast((e as Error).message,true); await status.reload(); }
    finally {setBusy(false);}
  }
  return <div className="stack">
    <Card title="Give everyone a role" subtitle="One-time assignment to current members, including people offline. Bots and members who already have the role are skipped.">
      <div className="row wrap">
        <select aria-label="Role to give everyone" className="input" style={{flex:"1 1 240px",minWidth:0}} value={selected} disabled={busy||active||status.loading} onChange={e=>setChoice(e.target.value)}>
          <option value="">Choose a role</option>
          {available.map(r=><option key={r.id} value={r.id}>@{r.name}</option>)}
        </select>
        <Button onClick={()=>send("preview")} disabled={!selected||busy||active||status.loading}>Preview assignment</Button>
      </div>
      <p className="small muted">Choose a role below both your highest role and MOTH’s. Staff and management roles are excluded at preview.</p>
      {status.error && <div role="alert">{status.error} <Button size="sm" onClick={()=>status.reload()}>Retry</Button></div>}
    </Card>
    {job && selected===job.roleId && <Card title={`@${job.name}`} actions={<Chip>{labels[job.state]}</Chip>}>
      <div className="stack">
        {job.state!=="scanning" && <>
          <div className="row wrap">
            <Chip tone="info">{job.total.toLocaleString()} targeted</Chip>
            <Chip>{job.existing.toLocaleString()} already assigned</Chip>
            <Chip>{job.bots.toLocaleString()} bots excluded</Chip>
          </div>
          {job.state==="ready" ? <>
            {job.verified && <strong role="alert">This is the verification role. Assigning it grants access without verification and leaves any Unverified role in place.</strong>}
            {job.channels>0 && <div>This role explicitly grants visibility in {job.channels} channels or categories. Check private channel access before continuing.</div>}
            {job.total>0 ? <div><Button variant="primary" disabled={busy || !!status.error} onClick={()=>send("apply")}>Give role to {job.total.toLocaleString()} members</Button></div> : <div>Everyone eligible already has this role.</div>}
            <div className="small muted">Preview expires after 10 minutes. Members joining later are not included.</div>
          </> : <>
            <Progress value={job.total?100*processed/job.total:0}/>
            <div role="status">{job.added} assigned · {job.skipped} skipped · {job.failed} failed · {job.total-processed} remaining</div>
            {job.error && <div role="alert">{job.error}</div>}
          </>}
        </>}
        {active && <div className="row wrap"><Button disabled={busy||job.state==="stopping"} onClick={()=>send("stop")}>Stop</Button>
          <span className="small muted">You can leave this page. Stopping keeps completed changes.</span></div>}
      </div>
    </Card>}
  </div>;
}
