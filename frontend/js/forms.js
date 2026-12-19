import { el } from './dom.js';

export function makeInput(label, name, value = '') {
  const input = el('input', 'field-input');
  input.name = name;
  input.value = value;
  const labelEl = el('label', 'field-label', label);
  labelEl.append(input);
  return { wrap: labelEl, input };
}

export function makeRadioGroup(name, options, labelledBy) {
  const wrap = el('div', 'radio-group');
  wrap.setAttribute('role', 'radiogroup');
  if (labelledBy) wrap.setAttribute('aria-labelledby', labelledBy);
  const inputs = [];
  for (const option of options) {
    const input = el('input', 'radio-input');
    input.type = 'radio';
    input.name = name;
    input.value = option.value;
    input.checked = option.checked;
    const label = el('label', 'radio-label');
    label.append(input, document.createTextNode(option.label));
    inputs.push(input);
    wrap.append(label);
  }
  return {
    wrap,
    selected: () => inputs.find((input) => input.checked)?.value ?? options[0]?.value ?? ''
  };
}

export function makeSelect(label, options, value, name) {
  const select = el('select', 'field-input');
  if (name) select.name = name;
  for (const option of options) {
    const optionEl = el('option', undefined, option.label);
    optionEl.value = option.value;
    select.append(optionEl);
  }
  // Неизвестное значение (удалённый член, год вне списка) не выбирало ничего и тихо
  // отправляло '' — показываем реальный вариант, а проблему сообщит валидация.
  const known = options.some((option) => option.value === value);
  select.value = known ? value : '';
  if (!known && options.length > 0) select.selectedIndex = 0;
  const labelEl = el('label', 'field-label', label);
  labelEl.append(select);
  return { wrap: labelEl, select };
}

export function makeCheckbox(label, checked) {
  const input = el('input', 'checkbox-input');
  input.type = 'checkbox';
  input.checked = checked;
  const labelEl = el('label', 'radio-label');
  labelEl.append(input, document.createTextNode(label));
  return { wrap: labelEl, input };
}