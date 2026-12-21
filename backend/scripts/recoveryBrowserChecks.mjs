// This function runs only in a same-origin test frame controller on loopback.
export async function runRecoveryChecks() {
  const ticket = location.hash.slice(1);
  history.replaceState(null,'',location.pathname);
  const frame = document.querySelector('iframe');
  const doc = () => frame.contentDocument;
  const find = selector => doc()?.querySelector(selector);
  const visible = element => element && element.getClientRects().length > 0;
  const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
  const check = ok => { if (!ok) throw new Error('Unexpected page state'); };
  async function until(get) {
    const end = Date.now()+30000;
    while (Date.now() < end) {
      const value = get();
      if (value) return value;
      await delay(50);
    }
    throw new Error('Timed out waiting for page state');
  }
  async function post(path,body) {
    const response = await fetch('/__recovery/'+path,{method:'POST',cache:'no-store',
      credentials:'omit',redirect:'error',headers:{'Content-Type':'application/json','X-Test-Ticket':ticket},
      body:JSON.stringify(body)});
    check(response.ok);
    return response.json();
  }
  function fill(element,value) {
    const win = frame.contentWindow;
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype,'value').set.call(element,value);
    element.dispatchEvent(new win.Event('input',{bubbles:true}));
  }
  const click = element => {
    check(visible(element) && !element.disabled);
    element.click();
  };
  async function widthCheck(width) {
    frame.width = String(width);
    frame.height = width === 390 ? '844' : '900';
    await until(() => frame.contentWindow.innerWidth === width);
    await doc().fonts.ready;
    await delay(150);
    const root = doc().documentElement;
    check(root.scrollWidth <= root.clientWidth+1);
  }
  let step = 'setup';
  try {
    const { role,email,password,id } = await post('claim',{});
    const host = role === 'host';
    step = 'login';
    frame.src = '/login';
    const user = await until(() => find('input[name="email"]:enabled'));
    fill(user,email);
    fill(find('input[name="password"]'),password);
    await delay(100);
    click(find('form.wh-auth-form button[type="submit"]'));
    step = 'bell';
    const bell = await until(() => find('a.wh-notification-bell[aria-label="Notifications, 1 unread"]'));
    click(bell);
    step = 'inbox';
    const row = await until(() => find('article.wh-notification-unread'));
    check(row.querySelector('h2').textContent === 'Booking cancelled');
    check(row.querySelector('p').textContent === 'The charging reservation was cancelled.');
    const link = host ? '/host/bookings?booking='+id : '/bookings/'+id;
    check(row.querySelector('a').getAttribute('href') === link);
    step = 'inbox-layout';
    await widthCheck(1280);
    await widthCheck(390);
    step = 'read';
    await until(() => row.querySelector('button:enabled'));
    click(row.querySelector('button'));
    await until(() => find('.wh-notification-controls p')?.textContent === '0 unread' &&
      !find('.wh-notification-unread'));
    const filter = label => [...doc().querySelectorAll('[aria-label="Notification filter"] button')]
      .find(button => button.textContent.trim() === label);
    click(filter('Unread'));
    await until(() => find('.wh-notification-empty h2')?.textContent === 'No unread notifications');
    click(filter('All'));
    const view = await until(() => find('.wh-notification-row a'));
    check(!find('.wh-notification-unread'));
    click(view);
    step = 'reservation';
    const card = await until(() => find(host ? 'article.wh-host-highlight' : '.wh-details .wh-history-card'));
    check(frame.contentWindow.location.pathname+frame.contentWindow.location.search === link);
    check(card.querySelector('dd')?.textContent === id);
    check(card.querySelector('.wh-history-status')?.textContent === 'Cancelled');
    if (host) check(!card.querySelector('button,a'));
    else check(!find('.wh-details section button,.wh-details section a,.wh-details address'));
    step = 'reservation-layout';
    await widthCheck(390);
    await widthCheck(1280);
    step = 'charging';
    // Follow an old charging bookmark to exercise actual refresh-cookie recovery.
    frame.src = (host ? '/host' : '')+'/bookings/'+id+'/charging';
    const hero = await until(() => find('.wh-charge-hero h2'));
    check(hero.textContent.toLowerCase() === 'cancelled');
    check(!!find('.wh-host-charge') === host);
    const actions = find('.wh-charge-actions');
    check(visible(actions) && !actions.querySelector('button,form,input,code'));
    check(actions.textContent.includes('No action currently available'));
    step = 'charging-layout';
    await widthCheck(1280);
    await widthCheck(390);
    step = 'refresh';
    frame.src = '/notifications';
    await until(() => find('.wh-notification-row') && find('.wh-notification-controls p')?.textContent === '0 unread');
    check(!find('.wh-notification-unread') && find('.wh-notification-row a').getAttribute('href') === link);
    await post('finish',{step:'passed'});
  } catch {
    await post('finish',{step}).catch(() => {});
  }
}
