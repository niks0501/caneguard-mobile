import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { FarmerLinkPicker } from '@/features/reports/components/FarmerLinkPicker';
import type { LinkedFarmer } from '@/features/reports/domain/linkedFarmer';

const ANA: LinkedFarmer = { uuid: '0b6f5a3e-4d6a-4a83-9f1e-3f6d2c1a9b10', name: 'Ana Reyes', barangay: 'Wawa' };
const BEN: LinkedFarmer = { uuid: '1c7a6b4f-5e7b-4b94-8a2f-4a7e3d2b0c21', name: 'Ben Cruz', barangay: 'Wawa' };

function Harness({
  barangay = 'Wawa',
  initial = null,
  isOnline = true,
  lookup,
  onChange,
}: {
  barangay?: string;
  initial?: LinkedFarmer | null;
  isOnline?: boolean | null;
  lookup: jest.Mock;
  onChange?: (farmer: LinkedFarmer | null) => void;
}) {
  const [chosen, setChosen] = useState<LinkedFarmer | null>(initial);
  return (
    <FarmerLinkPicker
      barangay={barangay}
      chosen={chosen}
      debounceMs={300}
      isOnline={isOnline}
      lookup={lookup}
      onChoose={(farmer) => {
        setChosen(farmer);
        onChange?.(farmer);
      }}
      onRemove={() => {
        setChosen(null);
        onChange?.(null);
      }}
      token="tok"
    />
  );
}

async function type(text: string) {
  await fireEvent.changeText(screen.getByTestId('field-report.farmer-link.search'), text);
}
async function settle() {
  await act(async () => {
    jest.advanceTimersByTime(300);
  });
}

describe('FarmerLinkPicker', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('waits for 3 characters, then lists name and barangay only', async () => {
    const lookup = jest.fn(async () => [ANA, BEN]);
    await render(<Harness lookup={lookup} />);

    await type('An');
    await settle();
    expect(lookup).not.toHaveBeenCalled();
    expect(screen.getByText('Type at least 3 letters to search.')).toBeOnTheScreen();

    await type('Ana');
    await settle();
    expect(lookup).toHaveBeenCalledWith(expect.objectContaining({ barangay: 'Wawa', query: 'Ana' }));
    expect(screen.getByText('Ana Reyes')).toBeOnTheScreen();
    expect(screen.getAllByText('Wawa')).toHaveLength(2);
  });

  it('adds a removable chip, keeps the free-text field out of it, and brings the search back on remove', async () => {
    const lookup = jest.fn(async () => [ANA]);
    const onChange = jest.fn();
    await render(<Harness lookup={lookup} onChange={onChange} />);
    await type('Ana');
    await settle();

    await fireEvent.press(screen.getByTestId(`field-report.farmer-link.result.${ANA.uuid}`));
    expect(onChange).toHaveBeenLastCalledWith(ANA);
    expect(screen.getByTestId('field-report.farmer-link.chip')).toBeOnTheScreen();
    expect(screen.getByLabelText('Linked Farmer account: Ana Reyes, Wawa')).toBeOnTheScreen();
    expect(screen.queryByTestId('field-report.farmer-link.search')).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByLabelText('Remove linked Farmer account Ana Reyes'));
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(screen.queryByTestId('field-report.farmer-link.chip')).not.toBeOnTheScreen();
    expect(screen.getByTestId('field-report.farmer-link.search')).toHaveProp('value', '');
  });

  it('shows a previously chosen farmer as a chip without searching', async () => {
    const lookup = jest.fn(async () => [ANA]);
    await render(<Harness initial={ANA} lookup={lookup} />);
    await settle();
    expect(screen.getByTestId('field-report.farmer-link.chip')).toBeOnTheScreen();
    expect(lookup).not.toHaveBeenCalled();
  });

  it('keeps a farmer chosen while online when the phone goes offline', async () => {
    const lookup = jest.fn(async () => [ANA]);
    await render(<Harness lookup={lookup} initial={ANA} isOnline={false} />);
    expect(screen.getByTestId('field-report.farmer-link.chip')).toBeOnTheScreen();
    expect(lookup).not.toHaveBeenCalled();
  });

  it('does not block offline: it says the link can wait and calls nothing', async () => {
    const lookup = jest.fn(async () => [ANA]);
    await render(<Harness lookup={lookup} isOnline={false} />);
    await type('Ana');
    await settle();
    expect(lookup).not.toHaveBeenCalled();
    expect(screen.getByText('You can link a Farmer account later; the office can also do it.')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.farmer-link.search')).toBeEnabled();
  });

  it('asks for the barangay first and keeps the search closed without one', async () => {
    const lookup = jest.fn(async () => [ANA]);
    await render(<Harness barangay="" lookup={lookup} />);
    expect(screen.getByText(/Choose the barangay first/)).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.farmer-link.search')).toBeDisabled();
  });

  it('explains an empty result', async () => {
    await render(<Harness lookup={jest.fn(async () => [])} />);
    await type('Zed');
    await settle();
    expect(screen.getByText(/No registered Farmer account found in this barangay/)).toBeOnTheScreen();
  });

  it('explains a failed search without a dead end', async () => {
    await render(
      <Harness
        lookup={jest.fn(async () => {
          throw new Error('boom');
        })}
      />,
    );
    await type('Zed');
    await settle();
    expect(screen.getByText(/You can link a Farmer account later; the office can also do it\./)).toBeOnTheScreen();
  });

  it('keeps every target at least 44pt tall, and the chip remove target 44pt square', async () => {
    const lookup = jest.fn(async () => [ANA]);
    await render(<Harness lookup={lookup} />);
    await type('Ana');
    await settle();
    const result = StyleSheet.flatten(screen.getByTestId(`field-report.farmer-link.result.${ANA.uuid}`).props.style);
    expect(result.minHeight).toBeGreaterThanOrEqual(44);

    await fireEvent.press(screen.getByTestId(`field-report.farmer-link.result.${ANA.uuid}`));
    const remove = StyleSheet.flatten(screen.getByTestId('field-report.farmer-link.remove').props.style);
    expect(remove.width).toBeGreaterThanOrEqual(44);
    expect(remove.height).toBeGreaterThanOrEqual(44);
    expect(screen.getByTestId('field-report.farmer-link.remove')).toHaveProp('accessibilityRole', 'button');
  });

  it('hides the remove control while the report is locked', async () => {
    const lookup = jest.fn();
    await render(
      <FarmerLinkPicker
        barangay="Wawa"
        chosen={ANA}
        disabled
        isOnline
        lookup={lookup}
        onChoose={jest.fn()}
        onRemove={jest.fn()}
        token="tok"
      />,
    );
    expect(screen.queryByTestId('field-report.farmer-link.remove')).not.toBeOnTheScreen();
  });
});
