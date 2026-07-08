(function(){const session=JSON.parse(localStorage.getItem("teslaSession")||"null");if(!session?.email){location.replace("login.html?next=dashboard.html");return}const raw=session.name||session.email.split("@")[0],name=raw.replace(/[._-]+/g," ").replace(/\b\w/g,c=>c.toUpperCase());document.querySelectorAll("[data-name]").forEach(e=>e.textContent=name);document.querySelector("[data-email]").textContent=session.email;document.querySelector("[data-initial]").textContent=name[0];const body=document.body;document.querySelector("[data-menu]").onclick=()=>body.classList.toggle("menu-open");document.querySelector(".backdrop").onclick=()=>body.classList.remove("menu-open");document.querySelector("[data-logout]").onclick=()=>{localStorage.removeItem("teslaSession");location.replace("login.html")};const links=[...document.querySelectorAll(".nav-link")],walletLink=links.find(e=>e.textContent.trim()==="Wallet"),investmentLink=links.find(e=>e.textContent.trim()==="Investments");if(walletLink){walletLink.href="wallet.html";walletLink.removeAttribute("data-demo")}if(investmentLink){investmentLink.href="investments.html";investmentLink.removeAttribute("data-demo")}const deposit=document.querySelector('[data-demo="Deposit flow coming soon"]'),withdraw=document.querySelector('[data-demo="Withdrawal flow coming soon"]');if(deposit){deposit.removeAttribute("data-demo");deposit.onclick=()=>location.href="wallet.html?view=deposit"}if(withdraw){withdraw.removeAttribute("data-demo");withdraw.onclick=()=>location.href="wallet.html?view=withdraw"}const quickInvest=[...document.querySelectorAll("[data-demo]")].find(e=>e.textContent.includes("Start Investing"));if(quickInvest){quickInvest.removeAttribute("data-demo");quickInvest.href="investments.html"}const toast=document.querySelector(".toast");document.querySelectorAll("[data-demo]").forEach(e=>e.onclick=x=>{x.preventDefault();toast.textContent=e.dataset.demo;toast.classList.add("show");clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>toast.classList.remove("show"),2200)})})();
(function(){const links=[...document.querySelectorAll(".nav-link")],routes={Stocks:"stocks.html",Portfolio:"portal.html","Investment Dashboard":"portal.html?view=analytics",Orders:"portal.html?view=orders",Account:"portal.html?view=profile"};links.forEach(link=>{const route=routes[link.textContent.trim()];if(route){link.href=route;link.removeAttribute("data-demo");link.onclick=null}});const trade=[...document.querySelectorAll("a")].find(e=>e.textContent.includes("Trade Stocks"));if(trade){trade.href="stocks.html";trade.removeAttribute("data-demo");trade.onclick=null}const viewPortfolio=[...document.querySelectorAll("a")].find(e=>e.textContent.includes("View Portfolio"));if(viewPortfolio){viewPortfolio.href="portal.html";viewPortfolio.removeAttribute("data-demo");viewPortfolio.onclick=null}})();
(async function(){
  const stylesheet=document.createElement("link");stylesheet.rel="stylesheet";stylesheet.href="dashboard-dynamic.css";document.head.appendChild(stylesheet);
  const money=cents=>Number(cents||0).toLocaleString("en-US",{style:"currency",currency:"USD",minimumFractionDigits:2});
  const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
  try{
    const response=await fetch("/api/dashboard",{credentials:"same-origin"}),data=await response.json();if(!response.ok)throw new Error(data.error||"Dashboard data could not be loaded.");
    document.querySelector(".hero .balance-value").textContent=money(Number(data.wallet.available_cents)/100);
    const stats=document.querySelectorAll(".stats .stat");
    const values=[
      [data.portfolio.currentValueCents,`${money(Number(data.portfolio.profitCents)/100)} accrued profit`],
      [data.portfolio.investedCents,`${data.portfolio.investmentCount} investment orders`],
      [data.stockOrders.reduce((sum,item)=>sum+Number(item.currentValueCents||0),0),`${data.portfolio.stockCount} stock positions`],
      [data.vehicles.length,`available vehicles`]
    ];
    stats.forEach((card,index)=>{if(!values[index])return;card.querySelector(".stat-value").textContent=index===3?values[index][0]:money(Number(values[index][0])/100);card.querySelector(".stat-change").textContent=values[index][1]});
    const orders=document.querySelector(".content-grid .panel:first-child");
    if(orders){
      orders.querySelector("h2").textContent="Available Cars";
      orders.querySelector(".subtitle").textContent="Tesla models and Cybertruck ready to order";
      const button=orders.querySelector(".view-all");button.textContent="View Inventory →";button.removeAttribute("data-demo");button.onclick=()=>location.href="cars.html";
      orders.querySelector(".orders").innerHTML=data.vehicles.length?data.vehicles.slice(0,3).map(vehicle=>`<a class="order vehicle-order" href="cars.html"><img src="${escapeHtml(vehicle.image_path)}" alt="${escapeHtml(vehicle.title)}"><div><div class="order-name">${escapeHtml(vehicle.title)}</div><div class="order-meta">${escapeHtml(vehicle.color||"Tesla")} · ${Number(vehicle.mileage).toLocaleString()} miles<br>Available now</div></div><div class="order-price">${money(Number(vehicle.price_cents)/100)}<br><span class="status available">Available</span></div></a>`).join(""):`<div class="empty-dynamic">No vehicles are currently available.</div>`;
    }
    const stockPanel=document.createElement("section");stockPanel.className="card panel dynamic-stock-orders";stockPanel.innerHTML=`<div class="panel-heading"><div><h2>Recent Stock Orders</h2><p class="subtitle">Projected at a 50% annual ROI over elapsed time</p></div><a class="view-all" href="stocks.html">Trade Stocks →</a></div><div class="stock-order-list">${data.stockOrders.length?data.stockOrders.slice(0,5).map(order=>`<div class="stock-order-row"><div><strong>${escapeHtml(order.symbol)}</strong><span>${(Number(order.shares_micros)/1e6).toLocaleString()} shares · ${escapeHtml(order.status)}</span></div><div><strong>${money(Number(order.currentValueCents)/100)}</strong><span class="${Number(order.profitCents)>=0?"gain":""}">+${money(Number(order.profitCents)/100)} accrued</span></div></div>`).join(""):`<div class="empty-dynamic">No stock orders yet. Your first order will appear here.</div>`}</div>`;
    document.querySelector(".content-grid").insertAdjacentElement("afterend",stockPanel);
  }catch(error){const toast=document.querySelector(".toast");toast.textContent=error.message;toast.classList.add("show")}
})();

(function(){
  const video=document.querySelector("[data-feature-video]")||document.querySelector("[data-dashboard-video]"),toggle=document.querySelector("[data-video-toggle]")||document.querySelector("[data-dashboard-video-toggle]");
  if(!video||!toggle||toggle.dataset.bound)return;
  toggle.dataset.bound="true";
  toggle.onclick=()=>{if(video.paused){video.muted=false;video.volume=1;video.play();toggle.classList.remove("is-paused");toggle.setAttribute("aria-label","Pause video")}else{video.pause();toggle.classList.add("is-paused");toggle.setAttribute("aria-label","Play video")}};
  video.muted=false;video.volume=1;video.play().catch(()=>toggle.classList.add("is-paused"));
})();

(function(){
  const themeStyle=document.createElement("link");themeStyle.rel="stylesheet";themeStyle.href="dashboard-theme.css";document.head.appendChild(themeStyle);
  const saved="light";
  const toggle=document.querySelector('.top-actions [data-demo^="Theme"]');
  const apply=theme=>{document.documentElement.dataset.theme=theme;localStorage.setItem("siteTheme",theme);if(toggle){toggle.classList.toggle("theme-toggle-active",theme==="dark");toggle.setAttribute("aria-label",`Switch to ${theme==="dark"?"light":"dark"} mode`);toggle.title=`Switch to ${theme==="dark"?"light":"dark"} mode`}};
  apply(saved);
  if(toggle){toggle.hidden=true;toggle.removeAttribute("data-demo");toggle.onclick=event=>event.preventDefault()}
})();

(async function(){
  const money=value=>Number(value||0).toLocaleString("en-US",{style:"currency",currency:"USD"});
  const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
  const grid=document.querySelector(".content-grid");if(!grid)return;
  if(!document.querySelector(".main > .experience"))return;
  try{
    const response=await fetch("/api/dashboard",{credentials:"same-origin"}),data=await response.json();if(!response.ok)throw new Error(data.error||"Dashboard data could not be loaded.");
    const panel=document.querySelector(".content-grid .panel:first-child");if(!panel)return;
    panel.querySelector("h2").textContent="Available Cars";
    panel.querySelector(".subtitle").textContent="Tesla models and Cybertruck ready to order";
    const button=panel.querySelector(".view-all");if(button){button.textContent="View Inventory →";button.removeAttribute("data-demo");button.onclick=()=>location.href="cars.html"}
    panel.querySelector(".orders").innerHTML=data.vehicles.length?data.vehicles.slice(0,3).map(vehicle=>`<a class="order vehicle-order" href="cars.html#inventory"><img src="${escapeHtml(vehicle.image_path)}" alt="${escapeHtml(vehicle.title)}"><div><div class="order-name">${escapeHtml(vehicle.title)}</div><div class="order-meta">${escapeHtml(vehicle.color||"Tesla")} · ${Number(vehicle.mileage||0).toLocaleString()} miles<br>Available now</div></div><div class="order-price">${money(Number(vehicle.price_cents)/100)}<br><span class="status available">Available</span></div></a>`).join(""):`<div class="empty-dynamic">No vehicles are currently available.</div>`;
  }catch(error){}
})();
