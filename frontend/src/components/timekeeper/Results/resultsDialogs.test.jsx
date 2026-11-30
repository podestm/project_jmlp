import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { publishConfirm } from './resultsDialogs.jsx';

describe('publishConfirm', () => {
  it.each([
    [true, /hned je vidět na webu/],
    [false, /Na webu bude vidět až po publikování závodu/],
  ])('says when the result list of a race (published: %s) is on the web', (published, text) => {
    const { message } = publishConfirm({ race: { race_nr: 'JMLP2026-01', published } });

    render(message);

    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
