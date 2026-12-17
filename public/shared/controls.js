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
    const labels = { up: '↑', down: '↓', left: '←', right: '→', select: 'o' };
    const icons = {
      home: '<path d="M3 11.5 12 4l9 7.5M5.5 10v9h13v-9M10 19v-5h4v5"/>',
      path: '<circle cx="4.5" cy="17.5" r="2"/><circle cx="12" cy="6" r="2"/><circle cx="19.5" cy="15.5" r="2"/><path d="m5.6 15.8 5.3-8.1m2.4-.1 5 6.3"/>'
    };
    for (const row of buttons) {
      for (const value of row) {
        if (!value) {
          const spacer = document.createElement('span');
          spacer.setAttribute('aria-hidden', 'true');
          wrapper.append(spacer);
          continue;
        }
        const button = makeButton(labels[value] || '');
        if (icons[value]) {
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
          icon.innerHTML = icons[value];
          button.append(icon);
        }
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
    for (const [value, label, ariaLabel] of [
      ['zoomOut', '-', 'Alejar nivel'],
      ['zoomIn', '+', 'Acercar nivel']
    ]) {
      const button = makeButton(label);
      button.classList.add(`nav-${value}`);
      button.disabled = Boolean(control.disabled?.[value]);
      button.setAttribute('aria-label', ariaLabel);
      button.addEventListener('click', () => submit(control.id, value));
      levelControls.append(button);
    }
    wrapper.append(levelControls);
  } else if (control.type === 'button' || control.type === 'dice') {
    const button = makeButton(control.label || (control.type === 'dice' ? '🎲 Tirar dado' : 'Continuar'));
    button.classList.toggle('secondary', control.style === 'secondary');
    button.disabled = Boolean(control.disabled);
    button.addEventListener('click', () => submit(control.id, true));
    wrapper.append(button);
  } else if (control.type === 'choice') {
    for (const option of control.options || []) {
      const button = makeButton('');
      if (option.image) {
        const image = document.createElement('img');
        image.src = option.image;
        image.alt = '';
        image.className = 'choice-image';
        button.append(image);
      }
      const label = document.createElement('span');
      label.textContent = option.label || String(option.id);
      button.append(label);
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
