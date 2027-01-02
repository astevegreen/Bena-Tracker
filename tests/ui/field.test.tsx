import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { Field, MoneyInput, Select, Switch, TextInput } from '../../src/ui/field.tsx';

describe('Field', () => {
  test('labels its control and describes it with the hint and the error', () => {
    render(
      <Field label="Name" hint="As printed" error="Enter a name">
        <TextInput />
      </Field>,
    );
    const input = screen.getByRole('textbox', { name: 'Name' });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const described = input.getAttribute('aria-describedby')?.split(' ') ?? [];
    expect(described.map((id) => document.getElementById(id)?.textContent)).toEqual([
      'As printed',
      'Enter a name',
    ]);
  });

  test('adds nothing when there is no hint or error', () => {
    render(
      <Field label="Kind">
        <Select>
          <option>One</option>
        </Select>
      </Field>,
    );
    const select = screen.getByRole('combobox', { name: 'Kind' });
    expect(select.hasAttribute('aria-describedby')).toBe(false);
    expect(select.hasAttribute('aria-invalid')).toBe(false);
  });

  test('a switch toggles from itself and from its label', async () => {
    const onChange = vi.fn();
    function Demo() {
      const [on, setOn] = useState(false);
      return (
        <Field label="Reminders" inline>
          <Switch
            checked={on}
            onChange={(next) => {
              onChange(next);
              setOn(next);
            }}
          />
        </Field>
      );
    }
    render(<Demo />);
    const control = screen.getByRole('switch', { name: 'Reminders' });
    await userEvent.click(control);
    expect(control.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(screen.getByText('Reminders'));
    expect(onChange.mock.calls).toEqual([[true], [false]]);
  });
});

describe('MoneyInput', () => {
  function Demo({ onChange = (_cents: number | null) => {}, keepLast = false }) {
    const [cents, setCents] = useState<number | null>(500);
    return (
      <>
        <Field label="Amount">
          <MoneyInput
            value={cents}
            onChange={(next) => {
              onChange(next);
              if (!keepLast || next !== null) setCents(next);
            }}
          />
        </Field>
        <button onClick={() => setCents(1250)}>Fill</button>
      </>
    );
  }

  test('gives cents or null, keeps the text as typed, and takes a value from outside', async () => {
    const onChange = vi.fn();
    render(<Demo onChange={onChange} />);
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Amount' });
    expect(input.value).toBe('5');
    expect(input.getAttribute('inputmode')).toBe('decimal');

    await userEvent.clear(input);
    await userEvent.type(input, '42.');
    expect(input.value).toBe('42.');
    expect(onChange).toHaveBeenLastCalledWith(4200);
    await userEvent.type(input, '505');
    expect(input.value).toBe('42.505');
    expect(onChange).toHaveBeenLastCalledWith(null);

    await userEvent.click(screen.getByRole('button', { name: 'Fill' }));
    expect(input.value).toBe('12.50');
  });

  test('does not undo typing when the parent ignores a null', async () => {
    render(<Demo keepLast />);
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Amount' });
    await userEvent.clear(input);
    expect(input.value).toBe('');
  });
});
