// Only fixed labels enter the call surface. No phone, contact, name or address.
const icons={
  bolt:'M14 2 4 14h7l-1 8 10-12h-7z',
  lock:'M6 10h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1M8 10V7a4 4 0 1 1 8 0v3m-4 5v2',
  person:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 6 0 0 1 16 0',
  accept:'M6 3H4a2 2 0 0 0-2 2c1 9 8 16 17 17a2 2 0 0 0 2-2v-3l-5-2-2 2a17 17 0 0 1-7-7l2-2-2-5Z',
  end:'M2 15v-3q10-8 20 0v3q0 1-1 1l-4-1q-1 0-1-1v-2q-4-2-8 0v2q0 1-1 1l-4 1q-1 0-1-1Z',
  mic:'M9 5a3 3 0 0 1 6 0v6a3 3 0 1 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1m-7 8v4m-3 0h6',
  muted:'M3 3l18 18M9 9v2a3 3 0 0 0 4 2.8M10 3a3 3 0 0 1 5 2v5M5 10v1a7 7 0 0 0 11.7 5M19 10v1a7 7 0 0 1-.3 2M12 18v4m-3 0h6',
  speaker:'M3 9h4l5-4v14l-5-4H3ZM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14',
  silent:'M3 9h4l5-4v14l-5-4H3ZM16 9l6 6m0-6-6 6',
  device:'M3 15v-3a9 9 0 0 1 18 0v3M3 14h4v7H5a2 2 0 0 1-2-2ZM21 14h-4v7h2a2 2 0 0 0 2-2Z',
  minimize:'M5 9l7 7 7-7',
  expand:'M5 15l7-7 7 7'
};
export function duration(ms){
  const n=Math.max(0,Math.floor(ms/1000));
  return [Math.floor(n/60),n%60].map(x=>String(x).padStart(2,'0')).join(':');
}
export function createCallView(doc,act,now=Date.now){
  const el=(tag,cls,text='')=>{
    const node=doc.createElement(tag);node.className=cls;node.textContent=text;return node;
  };
  function icon(name){
    const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');
    const path=doc.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    path.setAttribute('d',icons[name]);svg.append(path);return svg;
  }
  function button(action,symbol,title,style,pressed){
    const b=el('button','whv-button '+style);
    b.type='button';b.dataset.action=action;
    b.setAttribute('aria-label',title);b.title=title;
    if(pressed!==undefined)b.setAttribute('aria-pressed',String(pressed));
    const circle=el('span','whv-circle');circle.append(icon(symbol));
    b.append(circle,el('span','whv-label',title));
    b.onclick=()=>act(action);return b;
  }
  let current,dialog,bar,tick,signature,focusBefore;
  function clear(){
    clearInterval(tick);
    if(dialog?.open)dialog.close();
    dialog?.remove();bar?.remove();
    dialog=null;bar=null;
  }
  function render(view){
    if(!view){
      clear();current=null;signature=null;
      if(focusBefore?.isConnected)focusBefore.focus({preventScroll:true});
      focusBefore=null;return;
    }
    const key=JSON.stringify(view);
    if(signature===key)return;
    if(!current)focusBefore=doc.activeElement;
    const previous=doc.activeElement?.dataset?.action;
    signature=key;current=view;clear();
    const live=view.stage==='live',incoming=view.stage==='incoming';
    const who=view.peer==='Driver'?'Driver':'Host';
    const end=button('end','end','End call','whv-danger');
    const clock=el('span','whv-clock');
    if(live){
      const update=()=>{clock.textContent=duration(now()-view.connectedAt);};
      update();tick=setInterval(update,500);
    }
    if(view.compact&&live){
      bar=el('section','whv-root whv-bar');
      bar.setAttribute('aria-label','Ongoing WattHood call');
      const back=button('expand','expand','Return to call','whv-mini');
      bar.append(back,el('strong','',view.muted?'Muted':who),clock,end);
      doc.body.append(bar);back.focus({preventScroll:true});return;
    }
    dialog=el('dialog','whv-root whv-call');
    dialog.setAttribute('aria-label',incoming?'Incoming WattHood call':'WattHood voice call');
    dialog.oncancel=e=>{e.preventDefault();if(live)act('minimize');};
    const shell=el('div','whv-shell');
    const top=el('div','whv-top'),brand=el('div','whv-brand','WattHood');
    brand.prepend(icon('bolt'));top.append(brand);
    if(live)top.append(button('minimize','minimize','Minimize','whv-mini'));
    const body=el('div','whv-body');
    const status=el('div','whv-status',({
      incoming:'Incoming voice call',outgoing:'Calling…',dialing:'Starting call…',answering:'Answering…',
      joining:view.controls?'Waiting for audio…':'Connecting microphone…',live:'Connected',ending:'Declining…'
    })[view.stage]||'Connecting…');
    status.setAttribute('role','status');
    const avatar=el('div','whv-avatar');avatar.append(icon('person'));
    const badge=el('span','whv-badge');badge.append(icon('bolt'));avatar.append(badge);
    if(incoming||view.stage==='outgoing')avatar.classList.add('whv-ringing');
    const lock=el('p','whv-lock','In-app call · Numbers hidden');lock.prepend(icon('lock'));
    body.append(avatar,el('h2','whv-name',who),status);
    if(live)body.append(clock);
    body.append(lock);
    const controls=el('div','whv-controls');
    const row=el('div','whv-actions');
    const mic=button('mute',view.muted?'muted':'mic',view.muted?'Unmute':'Mute',view.muted?'whv-selected':'',view.muted);
    if(incoming){
      row.append(button('decline','end','Decline','whv-danger'),button('accept','accept','Accept','whv-green'));
    }else if(view.stage!=='ending'){
      if(view.controls){
        row.append(mic,button('sound',view.quiet?'silent':'speaker',view.quiet?'Sound off':'Sound on',
          view.quiet?'whv-selected':'',view.quiet));
        if(view.devices){
          const pick=button('device','device','Output','');pick.disabled=!!view.choosing;row.append(pick);
        }
      }
      if(!view.controls)row.append(end);
    }
    controls.append(row);
    if(view.controls)controls.append(end);
    const hint=incoming?'Accept to talk using your microphone.':
      view.muted?'Your microphone is muted.':view.quiet?'You silenced the other side.':
      view.stage==='joining'?'Allow microphone access when asked.':'Keep WattHood visible during the call.';
    controls.append(el('p','whv-hint',view.info||hint));
    shell.append(top,body,controls);dialog.append(shell);doc.body.append(dialog);
    dialog.showModal();
    const target=[...dialog.querySelectorAll('button')].find(b=>b.dataset.action===previous&&!b.disabled);
    (target||dialog.querySelector('button'))?.focus({preventScroll:true});
  }
  return {render,dispose:()=>render(null)};
}
