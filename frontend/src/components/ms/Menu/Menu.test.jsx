import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Menu } from './Menu.jsx';

const renderMenu = (props) => {
  const onPrint = vi.fn();
  const onDelete = vi.fn();
  render(
    <>
      <Menu
        label="Tisk"
        items={[
          { id: 'print', label: 'Startovka', onSelect: onPrint, note: 'Pořadí jako 1. kolo' },
          { id: 'delete', label: 'Smazat', onSelect: onDelete, danger: true, separated: true },
        ]}
        {...props}
      />
      <p>Mimo nabídku</p>
    </>,
  );
  return { onPrint, onDelete, button: screen.getByRole('button', { name: 'Tisk' }) };
};

describe('Menu', () => {
  it('opens with focus on the first item and runs the chosen action', async () => {
    const { onPrint, onDelete, button } = renderMenu();
    expect(screen.queryByRole('menu')).toBeNull();

    await userEvent.click(button);
    const item = screen.getByRole('menuitem', { name: 'Startovka' });
    expect(item).toHaveFocus();
    expect(item).toHaveAccessibleDescription('Pořadí jako 1. kolo');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Smazat' }));

    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onPrint).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('moves between items with arrow keys and wraps around', async () => {
    const { button } = renderMenu();
    await userEvent.click(button);

    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Smazat' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Startovka' })).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(screen.getByRole('menuitem', { name: 'Smazat' })).toHaveFocus();
  });

  it('closes on Escape and returns focus to the button', async () => {
    const { button } = renderMenu();
    await userEvent.click(button);

    await userEvent.keyboard('{Escape}');

    expect(screen.queryByRole('menu')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('closes on a click outside', async () => {
    const { button } = renderMenu();
    await userEvent.click(button);

    await userEvent.click(screen.getByText('Mimo nabídku'));

    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('cannot be opened while busy', () => {
    const { button } = renderMenu({ busy: true });
    expect(button).toBeDisabled();
  });
});
