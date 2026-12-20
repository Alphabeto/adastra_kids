export function renderControls(container, controls, submit) {
  container.replaceChildren(...controls.map(control => renderControl(control, submit)));
}

function renderControl(control, submit) {
  const wrapper = document.createElement('div');
  wrapper.className = 'control';
  if (control.position === 'action') wrapper.classList.add('action-row');
  if (control.type === 'dpad') {
    wrapper.classList.add('direction-pad');
    wrapper.setAttribute('role', 'group');
    wrapper.setAttribute('aria-label', 'Navegación espacial');
    const buttons = [
      [control.galaxyControls ? 'home' : null, 'up', control.galaxyControls ? 'path' : null],
      ['left', 'select', 'right'],
      [null, 'down', null]
    ];
    const labels = { up: 'Arriba', down: 'Abajo', left: 'Izquierda', right: 'Derecha', select: 'Seleccionar' };
    const icons = {
      up: '<path d="M12 20V4m-6 6 6-6 6 6"/>',
      down: '<path d="M12 4v16m-6-6 6 6 6-6"/>',
      left: '<path d="M20 12H4m6-6-6 6 6 6"/>',
      right: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
      select: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="2"/>',
      home: '<path d="M3 11.5 12 4l9 7.5M5.5 10v9h13v-9M10 19v-5h4v5"/>',
      path: '<circle cx="4.5" cy="17.5" r="2"/><circle cx="12" cy="6" r="2"/><circle cx="19.5" cy="15.5" r="2"/><path d="m5.6 15.8 5.3-8.1m2.4-.1 5 6.3"/>',
      zoomOut: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 4.5 4.5M7.5 10.5h6"/>',
      zoomIn: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 4.5 4.5M7.5 10.5h6m-3-3v6"/>'
    };
    for (const row of buttons) {
      for (const value of row) {
        if (!value) {
          const spacer = document.createElement('span');
          spacer.setAttribute('aria-hidden', 'true');
          wrapper.append(spacer);
          continue;
        }
        const button = makeButton('');
        button.append(makeNavigationIcon(icons[value]));
        button.classList.add(`nav-${value}`);
        button.disabled = Boolean(control.disabled?.[value]);
        button.setAttribute('aria-label', value === 'home' ? 'Seleccionar estrella de origen'
          : value === 'path' ? 'Mostrar recorrido' : labels[value]);
        if (value === 'path') button.setAttribute('aria-pressed', String(Boolean(control.showStarPath)));
        button.addEventListener('click', () => submit(control.id, value));
        wrapper.append(button);
      }
    }
    const levelControls = document.createElement('div');
    levelControls.className = 'nav-level-controls';
    const levels = [
      ['zoomOut', control.siteControls ? 'Salir al mapa' : 'Alejar nivel'],
      ...(!control.siteControls ? [['zoomIn', 'Acercar nivel']] : [])
    ];
    for (const [value, ariaLabel] of levels) {
      const button = makeButton('');
      button.append(makeNavigationIcon(icons[value]));
      button.classList.add(`nav-${value}`);
      button.disabled = Boolean(control.disabled?.[value]);
      button.setAttribute('aria-label', ariaLabel);
      button.addEventListener('click', () => submit(control.id, value));
      levelControls.append(button);
    }
    wrapper.append(levelControls);
  } else if (control.type === 'button' || control.type === 'dice') {
    const label = control.label || (control.type === 'dice' ? '🎲 Tirar dado' : 'Continuar');
    const rich = control.icon || control.description || control.detail;
    const button = makeButton(rich ? '' : label);
    if (rich) appendButtonText(button, { ...control, label });
    button.classList.toggle('secondary', control.style === 'secondary');
    button.disabled = Boolean(control.disabled);
    button.addEventListener('click', () => submit(control.id, true));
    wrapper.append(button);
  } else if (control.type === 'choice') {
    for (const option of control.options || []) {
      const button = makeButton('');
      button.disabled = Boolean(option.disabled);
      if (option.image) {
        const image = document.createElement('img');
        image.src = option.image;
        image.alt = '';
        image.className = 'choice-image';
        button.append(image);
      }
      appendButtonText(button, { ...option, label: option.label || String(option.id) });
      button.classList.toggle('selected', Boolean(option.selected));
      if (option.color) {
        button.style.setProperty('--choice-color', option.color);
        button.classList.add('color-coded');
      }
      button.setAttribute('aria-pressed', String(Boolean(option.selected)));
      button.addEventListener('click', () => submit(control.id, option.id));
      wrapper.append(button);
    }
  } else if (control.type === 'numpad') {
    const display = document.createElement('output');
    display.className = 'code-display';
    display.textContent = ''.padEnd(control.length, '•');
    wrapper.append(display);
    let value = '';
    for (const digit of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓']) {
      const button = makeButton(digit);
      button.classList.add('digit');
      button.addEventListener('click', () => {
        if (digit === '⌫') value = value.slice(0, -1);
        else if (digit === '✓' && value.length === control.length) submit(control.id, value);
        else if (/^\d$/.test(digit) && value.length < control.length) value += digit;
        display.textContent = value.padEnd(control.length, '•');
      });
      wrapper.append(button);
    }
  } else if (control.type === 'text') {
    const message = document.createElement('p');
    message.textContent = control.text || '';
    wrapper.append(message);
  } else {
    const message = document.createElement('p');
    message.className = 'unsupported';
    message.textContent = `Control no soportado: ${control.type}`;
    wrapper.append(message);
  }
  return wrapper;
}

function makeButton(label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  return button;
}

function makeNavigationIcon(contents) {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('width', '30');
  icon.setAttribute('height', '30');
  icon.setAttribute('aria-hidden', 'true');
  icon.setAttribute('fill', 'none');
  icon.setAttribute('stroke', 'currentColor');
  icon.setAttribute('stroke-width', '1.6');
  icon.setAttribute('stroke-linecap', 'round');
  icon.setAttribute('stroke-linejoin', 'round');
  icon.innerHTML = contents;
  return icon;
}

const buttonIcons = {
  tools: '<path d="M14.5 6.5a5 5 0 0 0-6.4 6.4l-4.6 4.6a2.1 2.1 0 0 0 3 3l4.6-4.6a5 5 0 0 0 6.4-6.4l-3.1 3.1-3-3z"/>',
  gear: '<path d="M9.8 3.1h4.4l.5 2.2 1.7.7 1.9-1.2 3.1 3.1-1.2 1.9.7 1.7 2.1.5v4.4l-2.1.5-.7 1.7 1.2 1.9-3.1 3.1-1.9-1.2-1.7.7-.5 2.1H9.8l-.5-2.1-1.7-.7-1.9 1.2-3.1-3.1 1.2-1.9-.7-1.7-2.1-.5v-4.4l2.1-.5.7-1.7-1.2-1.9 3.1-3.1 1.9 1.2 1.7-.7z" transform="translate(2 2) scale(.83)"/><circle cx="12" cy="12" r="3"/>',
  fuel: '<path d="M5 21V4h10v17M3 21h14M5 8h10M7 6h6M15 12h2a2 2 0 0 1 2 2v3a1.5 1.5 0 0 0 3 0V9l-3-3"/>'
};

function appendButtonText(button, data) {
  if (!data.icon && !data.description && !data.detail) {
    const label = document.createElement('span');
    label.textContent = data.label;
    button.append(label);
    return;
  }
  button.classList.add('rich-control');
  if (Object.hasOwn(buttonIcons, data.icon)) {
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.classList.add('control-icon');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '1.7');
    icon.setAttribute('stroke-linecap', 'round');
    icon.setAttribute('stroke-linejoin', 'round');
    icon.innerHTML = buttonIcons[data.icon];
    button.append(icon);
  }
  const copy = document.createElement('span');
  copy.className = 'control-copy';
  for (const [field, className] of [['label', 'control-title'], ['description', 'control-description'], ['detail', 'control-detail']]) {
    if (!data[field]) continue;
    const text = document.createElement('span');
    text.className = className;
    text.textContent = data[field];
    copy.append(text);
  }
  button.append(copy);
}
