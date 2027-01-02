import './helpers.ts';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useState } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { Sheet } from '../../src/ui/sheet.tsx';

function Demo({ onClose = () => {}, stubborn = false }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <Sheet
        open={open}
        title="Edit"
        onClose={() => {
          onClose();
          if (!stubborn) setOpen(false);
        }}
        footer={<button>Save</button>}
      >
        <input aria-label="Name" data-autofocus="" />
      </Sheet>
    </>
  );
}

async function openSheet(ui = <Demo />) {
  const user = userEvent.setup();
  render(ui);
  await user.click(screen.getByRole('button', { name: 'Open' }));
  return user;
}

describe('Sheet', () => {
  test('mounts its content only while open, named by its title', async () => {
    render(<Demo />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByLabelText('Name')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('dialog', { name: 'Edit' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDefined();
  });

  test('moves focus in, and back on closing', async () => {
    const user = await openSheet();
    expect(document.activeElement).toBe(screen.getByLabelText('Name'));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open' }));
  });

  test('asks to close on Escape or back, and leaves the closing to the parent', async () => {
    const onClose = vi.fn();
    await openSheet(<Demo onClose={onClose} stubborn />);
    const cancel = new Event('cancel', { cancelable: true });
    fireEvent(screen.getByRole('dialog'), cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog')).toBeDefined();
  });

  test('asks to close when the browser closes it anyway, and reopens if the parent declines', async () => {
    const onClose = vi.fn();
    await openSheet(<Demo onClose={onClose} stubborn />);
    const dialog = screen.getByRole<HTMLDialogElement>('dialog');
    dialog.close();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(dialog.open).toBe(true));
  });

  test('closes on a backdrop tap, not on a drag that starts inside', async () => {
    const onClose = vi.fn();
    await openSheet(<Demo onClose={onClose} stubborn />);
    const dialog = screen.getByRole('dialog');
    const outside = { clientX: 10, clientY: 10 };

    fireEvent.pointerDown(screen.getByLabelText('Name'), outside);
    fireEvent.click(dialog, outside);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.pointerDown(dialog, outside);
    fireEvent.click(dialog, outside);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('stays open under StrictMode, which opens it twice', async () => {
    const onClose = vi.fn();
    await openSheet(
      <StrictMode>
        <Demo onClose={onClose} />
      </StrictMode>,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole<HTMLDialogElement>('dialog').open).toBe(true);
  });
});
