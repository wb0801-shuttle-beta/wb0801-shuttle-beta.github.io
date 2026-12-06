export const html=value=>String(value??'').replace(/[&<>"']/g,char=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;',
})[char]);
export const labels=Object.freeze({MS:'男单',WS:'女单',MD:'男双',WD:'女双',XD:'混双'});
export const btn=(action,label,kind='soft',extra='')=>
  `<button type="button" class="${kind}" data-action="${action}" ${extra}>${html(label)}</button>`;
export const opt=(items,current)=>items.map(([key,title])=>
  `<option value="${html(key)}"${key===current?' selected':''}>${html(title)}</option>`).join('');
export const portrait=id=>`<span class="art-portrait" data-portrait="${html(id)}" hidden aria-hidden="true"></span>`;
