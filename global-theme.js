(function(){
  const marketFallback=[
    {symbol:"TSLA",price:268.42,percentChange:1.84},
    {symbol:"AAPL",price:229.35,percentChange:.74},
    {symbol:"NVDA",price:158.09,percentChange:2.12},
    {symbol:"MSFT",price:503.51,percentChange:.38},
    {symbol:"AMZN",price:224.18,percentChange:-.21},
    {symbol:"GOOGL",price:201.42,percentChange:.65},
    {symbol:"META",price:716.21,percentChange:1.09},
    {symbol:"NFLX",price:1211.64,percentChange:-.44}
  ];
  const marketTicker=document.createElement("div");
  marketTicker.className="market-ticker";
  marketTicker.setAttribute("role","status");
  marketTicker.setAttribute("aria-label","Financial market ticker");
  marketTicker.innerHTML='<div class="market-ticker-label">Markets</div><div class="market-ticker-window"><div class="market-ticker-track" data-market-ticker-track></div></div>';
  document.body.prepend(marketTicker);
  document.body.classList.add("has-market-ticker");
  if(!document.querySelector(".topbar")&&!document.querySelector(".public-top-nav"))document.body.style.paddingTop="34px";
  const renderTicker=quotes=>{
    const items=quotes.map(item=>{
      const change=Number(item.percentChange||0),down=change<0;
      return `<span class="market-ticker-item"><span class="market-ticker-symbol">${item.symbol}</span><span class="market-ticker-price">$${Number(item.current??item.price).toFixed(2)}</span><span class="market-ticker-change ${down?"down":""}">${down?"":"+"}${change.toFixed(2)}%</span></span>`;
    }).join("");
    marketTicker.querySelector("[data-market-ticker-track]").innerHTML=items+items;
  };
  renderTicker(marketFallback);
  fetch("/api/stocks/quotes?symbols=TSLA,AAPL,NVDA,MSFT,AMZN,GOOGL,META,NFLX",{credentials:"same-origin"}).then(response=>response.ok?response.json():null).then(data=>{if(data?.quotes?.length)renderTicker(data.quotes)}).catch(()=>{});

  const root=document.documentElement;
  const logos=[...document.querySelectorAll("img")].filter(image=>/Tesla Drives/i.test(image.alt||"")||/hhb7Yj6zdj7QzEX/i.test(image.src));
  logos.forEach(image=>image.dataset.lightLogo=image.getAttribute("src"));
  const apply=theme=>{root.dataset.theme=theme;localStorage.setItem("siteTheme",theme);logos.forEach(image=>{image.src="/images/teslalogo2.png";image.setAttribute("data-brand-logo","")});document.querySelectorAll("[data-global-theme-control]").forEach(button=>{button.textContent=theme==="dark"?"☀":"☾";button.title=`Switch to ${theme==="dark"?"light":"dark"} mode`;button.setAttribute("aria-label",button.title)})};
  const toggle=()=>apply(root.dataset.theme==="dark"?"light":"dark");
  window.toggleTheme=toggle;
  let control=document.querySelector("[data-theme-toggle], .top-actions button:first-child, [onclick*='toggleTheme']");
  if(control){control.dataset.globalThemeControl="";control.removeAttribute("onclick");control.onclick=event=>{event.preventDefault();event.stopImmediatePropagation();toggle()}}
  else{control=document.createElement("button");control.type="button";control.className="global-theme-toggle";control.dataset.globalThemeControl="";control.onclick=toggle;document.body.appendChild(control)}
  apply(localStorage.getItem("siteTheme")||root.dataset.theme||"dark");
  root.dataset.theme="light";
  root.classList.remove("dark");
  localStorage.removeItem("siteTheme");
  localStorage.removeItem("theme");
  window.toggleTheme=()=>{};
  document.querySelectorAll("[data-theme-toggle], [data-global-theme-control], [onclick*='toggleTheme']").forEach(control=>control.remove());

  const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
  const bell=[...document.querySelectorAll("button")].find(button=>button.querySelector('use[href="#bell"]'));
  if(bell){
    bell.removeAttribute("data-demo");bell.removeAttribute("data-toast");
    const drawer=document.createElement("section");drawer.className="notification-drawer";drawer.hidden=true;drawer.innerHTML='<div class="notification-drawer-head"><h2>Notifications</h2><button type="button" data-notification-close>×</button></div><div class="notification-list"><div class="notification-empty">Loading notifications…</div></div>';document.body.appendChild(drawer);
    const badge=bell.querySelector(".badge")||Object.assign(document.createElement("span"),{className:"badge"});if(!badge.parentNode)bell.appendChild(badge);
    const setBadge=count=>{badge.textContent=count;badge.hidden=!count;bell.title=count?`${count} unread notification${count===1?"":"s"}`:"No unread notifications";bell.setAttribute("aria-label",bell.title)};
    const load=async()=>{try{const response=await fetch("/api/notifications",{credentials:"same-origin"});if(!response.ok)return;const data=await response.json(),unread=Number(data.unreadCount||0);setBadge(unread);drawer.querySelector(".notification-list").innerHTML=data.notifications.length?data.notifications.map(item=>`<button class="notification-item ${item.is_read?"opened":"unread"}" data-notification-id="${escapeHtml(item.public_id)}"><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.message)}</p><span class="notification-state">${item.is_read?"Opened":"Unread"}</span><time>${new Date(item.created_at).toLocaleString()}</time></button>`).join(""):'<div class="notification-empty">You have no notifications yet.</div>';drawer.querySelectorAll("[data-notification-id]").forEach(item=>item.onclick=async()=>{if(item.classList.contains("unread")){await fetch(`/api/notifications/${encodeURIComponent(item.dataset.notificationId)}/read`,{method:"POST",credentials:"same-origin"});item.classList.remove("unread");item.classList.add("opened");const state=item.querySelector(".notification-state");if(state)state.textContent="Opened";setBadge(Math.max(0,Number(badge.textContent||0)-1))}})}catch{}};
    bell.onclick=event=>{event.preventDefault();event.stopImmediatePropagation();drawer.hidden=!drawer.hidden;if(!drawer.hidden)load()};drawer.querySelector("[data-notification-close]").onclick=()=>drawer.hidden=true;load();setInterval(load,30000);
  }
})();
