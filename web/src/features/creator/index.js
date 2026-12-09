async function request(route,body) {
  const res=await fetch('/api/creator/'+route,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const result=await res.json();
  if (!res.ok) throw Object.assign(new Error(result.error ?? 'Request failed'),{status:res.status});
  return result;
}

export async function creatorPage(root) {
  root.innerHTML='<section class="collection"><header class="collection-head"><h1>Creator desk</h1></header><div class="reader-menu"></div><p role="status"></p></section>';
  const panel=root.querySelector('.reader-menu'),status=root.querySelector('[role="status"]');
  const button=(name,action)=>{
    const b=document.createElement('button'); b.type='button';b.textContent=name;b.className='text-link';
    b.onclick=async()=>{
      b.disabled=true;status.textContent='';
      try {await action();} catch(e){status.textContent=e.message;} finally {b.disabled=false;}
    };
    panel.append(b);
  };
  let account;
  try {account=await request('account');}
  catch(e) {
    if (e.status!==401) status.textContent=e.message;
    button('Connect Instagram',async()=>{location.assign((await request('connect',{})).authorizationUrl);});return;
  }
  const name=document.createElement('p');name.textContent='Signed in as @'+account.username;panel.append(name);
  const form=document.createElement('form');
  form.innerHTML='<p><label>Reel <select name="url" required></select></label></p><input type="hidden" name="language" value="en"><p>Contribute a Reel recorded in English.</p><p><label>Spoken transcript <textarea name="text" rows="5"></textarea></label></p><p><label>Or original WAV or MP4 file (12 MB maximum) <input type="file" name="media" accept="audio/wav,video/mp4"></label></p><p><label><input type="checkbox" name="analysis" required> I confirm the original audio is in English and authorize Khabar to process this contribution, including transcription of an uploaded file.</label></p><p><label><input type="checkbox" name="excerpt"> Allow attributed excerpts in published stories</label></p><p><label><input type="checkbox" name="hosted"> Allow hosted model processing</label></p><button class="primary-btn">Contribute</button>';
  panel.append(form);
  let after;
  async function load() {
    const data=await request('media'+(after?'?after='+encodeURIComponent(after):''));
    for (const item of data.items) form.elements.url.add(new Option(item.url,item.url));
    after=data.next;
    if (!form.elements.url.length) status.textContent='No eligible Reels on this page.';
  }
  button('Load more Reels',async()=>{if (after) await load(); else status.textContent='All available Reels loaded.';});
  form.onsubmit=async event=>{
    event.preventDefault();
    const submit=form.querySelector('button'); submit.disabled=true;
    try {
      const f=form.elements,file=f.media.files[0],text=f.text.value.trim();
      if (Boolean(file)===Boolean(text)) throw new Error('Choose one transcript or media file.');
      const body={url:f.url.value,language:f.language.value,grant:{analyze:true,transcribe:Boolean(file),excerpt:f.excerpt.checked,hosted:f.hosted.checked}};
      if (file) {
        if (file.size>12000000) throw new Error('File exceeds 12 MB.');
        body.base64=await new Promise((resolve,reject)=>{
          const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);
        });
      } else body.text=text;
      const result=await request(file?'uploads':'transcripts',body);
      await creatorPage(root);
      root.querySelector('[role="status"]').textContent='Contribution received. '+result.id;
    } catch(e) {status.textContent=e.message;} finally {submit.disabled=false;}
  };
  for (const item of account.uploads.filter(x=>!x.revoked)) button('Withdraw upload '+item.id.slice(0,8),async()=>{await request('uploads/revoke',{id:item.id});await creatorPage(root);});
  for (const item of account.transcripts.filter(x=>!x.revoked)) button('Withdraw transcript '+item.post_id.slice(0,8),async()=>{await request('revoke',{postId:item.post_id});await creatorPage(root);});
  button('Disconnect Instagram',async()=>{await request('disconnect',{});await creatorPage(root);});
  try {await load();} catch(e){status.textContent=e.message;}
}

