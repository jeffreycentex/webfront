// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { mileageSettings, sortKeyAfter } from '@webfront/shared';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearLocalData, put, reader } from '@/data';
import { localToday } from '@/lib/periods';
import { ToastProvider } from '@/ui';
import { MileagePage } from './MileagePage';
import MileageSettings from './MileageSettings';
import MileageWidget, { LAST_ROUTE_KEY } from './MileageWidget';
import { mileageSearchProvider } from './search';

beforeEach(clearLocalData);
afterEach(cleanup);

const wrap = (ui: React.ReactNode, path = '/mileage') =>
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </ToastProvider>,
  );

const addRoute = (name: string, miles: number, extra: Record<string, unknown> = {}) =>
  put('mileageRoutes', {
    name,
    from: 'New Braunfels',
    to: 'Business Office',
    miles,
    defaultPurpose: 'Clinic',
    sortKey: sortKeyAfter((extra.after as string) ?? null),
    ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== 'after')),
  });

const liveTrips = () => reader.list('mileageTrips');
const NB = 'New Braunfels → Business Office';

describe('Mileage page', () => {
  it('logs a trip from a saved route, copying its fields', async () => {
    const user = userEvent.setup();
    const route = await addRoute(NB, 32);
    wrap(<MileagePage />);
    const picker = await screen.findByLabelText('Saved route');
    expect(within(picker).getByRole('option', { name: `${NB} (32 mi)` })).toBeInTheDocument();
    await user.selectOptions(picker, route.id);
    expect(screen.getByLabelText('From')).toHaveValue('New Braunfels');
    expect(screen.getByLabelText('Miles')).toHaveValue('32');
    expect(screen.getByLabelText('Purpose')).toHaveValue('Clinic');
    expect(screen.queryByLabelText('Save as route')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Log trip' }));
    await waitFor(async () => expect(await liveTrips()).toHaveLength(1));
    expect((await liveTrips())[0]).toMatchObject({
      date: localToday(),
      from: 'New Braunfels',
      to: 'Business Office',
      miles: 32,
      purpose: 'Clinic',
      roundTrip: false,
      routeId: route.id,
    });
    const list = await screen.findByRole('list', { name: 'Trips' });
    expect(within(list).getByText(/New Braunfels → Business Office/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('round trip doubles the miles shown and stored, and halves them back', async () => {
    const user = userEvent.setup();
    const route = await addRoute(NB, 32);
    wrap(<MileagePage />);
    await user.selectOptions(await screen.findByLabelText('Saved route'), route.id);
    const rt = screen.getByRole('switch', { name: 'Round trip' });
    await user.click(rt);
    expect(screen.getByLabelText('Miles')).toHaveValue('64');
    await user.click(rt);
    expect(screen.getByLabelText('Miles')).toHaveValue('32');
    await user.click(rt);
    await user.click(screen.getByRole('button', { name: 'Log trip' }));
    await waitFor(async () => expect(await liveTrips()).toHaveLength(1));
    expect((await liveTrips())[0]).toMatchObject({ miles: 64, roundTrip: true });
    const list = await screen.findByRole('list', { name: 'Trips' });
    expect(within(list).getByText('Round trip')).toBeInTheDocument();
  });

  it('logs a typed trip with Enter and saves it as a route (one-way miles)', async () => {
    const user = userEvent.setup();
    wrap(<MileagePage />);
    await user.type(await screen.findByLabelText('From'), 'Home');
    await user.type(screen.getByLabelText('To'), 'Bank');
    await user.click(screen.getByRole('switch', { name: 'Round trip' }));
    await user.type(screen.getByLabelText('Miles'), '12.5');
    await user.type(screen.getByLabelText('Purpose'), 'Deposit');
    await user.click(screen.getByLabelText('Save as route'));
    expect(screen.getByLabelText('Route name')).toHaveAttribute('placeholder', 'Home → Bank');
    await user.type(screen.getByLabelText('Notes'), 'cheques{Enter}');
    await waitFor(async () => expect(await reader.list('mileageRoutes')).toHaveLength(1));
    expect((await liveTrips())[0]).toMatchObject({
      from: 'Home',
      to: 'Bank',
      miles: 12.5,
      roundTrip: true,
      purpose: 'Deposit',
      notes: 'cheques',
      routeId: null,
    });
    expect((await reader.list('mileageRoutes'))[0]).toMatchObject({
      name: 'Home → Bank',
      miles: 6.3, // 12.5 / 2 rounded to one decimal
      defaultPurpose: 'Deposit',
    });
  });

  it('validates the form', async () => {
    const user = userEvent.setup();
    wrap(<MileagePage />);
    await user.type(await screen.findByLabelText('Miles'), 'lots');
    await user.click(screen.getByRole('button', { name: 'Log trip' }));
    expect(await screen.findByText('Enter where you started.')).toBeInTheDocument();
    expect(screen.getByText(/0 to 100,000/)).toBeInTheDocument();
    expect(await liveTrips()).toHaveLength(0);
  });

  it('editing a route leaves trips already logged unchanged', async () => {
    const user = userEvent.setup();
    const route = await addRoute(NB, 32);
    await put('mileageTrips', {
      date: localToday(),
      from: route.from,
      to: route.to,
      miles: 32,
      purpose: 'Clinic',
      routeId: route.id,
    });
    wrap(<MileagePage />);
    await user.click(await screen.findByRole('button', { name: `Edit ${NB}` }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit route' });
    const miles = within(sheet).getByLabelText('Miles one way');
    await user.clear(miles);
    await user.type(miles, '40');
    const to = within(sheet).getByLabelText('To');
    await user.clear(to);
    await user.type(to, 'New Office');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(async () =>
      expect((await reader.get('mileageRoutes', route.id))!.miles).toBe(40),
    );
    expect((await liveTrips())[0]).toMatchObject({ miles: 32, to: 'Business Office' });
  });

  it('adds, reorders and deletes routes with Undo', async () => {
    const user = userEvent.setup();
    const a = await addRoute('Alpha', 1);
    await addRoute('Bravo', 2, { after: a.sortKey });
    wrap(<MileagePage />);
    const list = await screen.findByRole('list', { name: 'Saved routes' });
    await user.click(within(list).getByRole('button', { name: 'Move Bravo up' }));
    await waitFor(() =>
      expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('Bravo'),
    );
    await user.click(screen.getByRole('button', { name: 'Add route' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add route' });
    await user.type(within(sheet).getByLabelText('From'), 'Home');
    await user.type(within(sheet).getByLabelText('To'), 'Lab');
    await user.type(within(sheet).getByLabelText('Miles one way'), '7.4{Enter}');
    await waitFor(async () => expect(await reader.list('mileageRoutes')).toHaveLength(3));
    expect((await within(list).findAllByText('Home → Lab')).length).toBeGreaterThan(0);
    expect(within(list).getAllByRole('listitem')[2]).toHaveTextContent('Home → Lab');

    await user.click(within(list).getByRole('button', { name: 'Delete Alpha' }));
    await waitFor(async () => expect(await reader.list('mileageRoutes')).toHaveLength(2));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await reader.list('mileageRoutes')).toHaveLength(3));
  });

  it('shows totals and the amount in cents; edits in a sheet; deletes with Undo', async () => {
    const user = userEvent.setup();
    const today = localToday();
    await put(
      'settings',
      { value: { [today.slice(0, 4)]: 0.725 } as never },
      { id: 'mileage.rates' },
    );
    await put('mileageTrips', { date: today, from: 'A', to: 'B', miles: 32, purpose: 'x' });
    await put('mileageTrips', { date: today, from: 'C', to: 'D', miles: 64.3, purpose: 'y' });
    wrap(<MileagePage />);
    const dl = await screen.findByLabelText('Totals');
    await waitFor(() => expect(dl).toHaveTextContent('Trips2'));
    expect(dl).toHaveTextContent('Miles96.3');
    // 96.3 × 0.725 = 69.8175 → $69.82
    expect(dl).toHaveTextContent('$69.82 at $0.725/mi');

    await user.click(screen.getByRole('button', { name: /^Edit trip A → B/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit trip' });
    const miles = within(sheet).getByLabelText('Miles');
    await user.clear(miles);
    await user.type(miles, '30{Enter}');
    await waitFor(() => expect(dl).toHaveTextContent('Miles94.3'));

    await user.click(screen.getByRole('button', { name: /^Delete trip C → D/ }));
    await waitFor(() => expect(dl).toHaveTextContent('Trips1'));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(dl).toHaveTextContent('Trips2'));
  });

  it('opens the edit sheet from ?edit=<id>', async () => {
    const t = await put('mileageTrips', { date: localToday(), from: 'A', to: 'B', miles: 3 });
    wrap(<MileagePage />, `/mileage?edit=${t.id}`);
    const sheet = await screen.findByRole('dialog', { name: 'Edit trip' });
    expect(within(sheet).getByLabelText('Miles')).toHaveValue('3');
  });
});

describe('Mileage widget', () => {
  it('logs the chosen route for today; Undo removes it', async () => {
    const user = userEvent.setup();
    const route = await addRoute(NB, 32);
    wrap(<MileageWidget />, '/');
    expect(await screen.findByTestId('mileage-month-miles')).toHaveTextContent('0 mi');
    expect(screen.getByLabelText('Route')).toHaveValue(route.id);
    expect(screen.getByLabelText('Purpose')).toHaveAttribute('placeholder', 'Clinic');
    await user.click(screen.getByRole('button', { name: 'Log for today' }));
    await waitFor(async () => expect(await liveTrips()).toHaveLength(1));
    expect((await liveTrips())[0]).toMatchObject({
      date: localToday(),
      miles: 32,
      roundTrip: false,
      purpose: 'Clinic',
      routeId: route.id,
    });
    await waitFor(() =>
      expect(screen.getByTestId('mileage-month-miles')).toHaveTextContent('32 mi'),
    );
    expect(screen.getByRole('button', { name: 'Edit trip' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await liveTrips()).toHaveLength(0));
    await waitFor(() =>
      expect(screen.getByTestId('mileage-month-miles')).toHaveTextContent('0 mi'),
    );
  });

  it('lists every saved route, logs with a typed purpose and round trip, and remembers the route', async () => {
    const user = userEvent.setup();
    localStorage.removeItem(LAST_ROUTE_KEY);
    const { unmount } = wrap(<MileageWidget />, '/');
    expect(await screen.findByRole('link', { name: 'Mileage page' })).toHaveAttribute(
      'href',
      '/mileage',
    );
    unmount();
    let last: string | null = null;
    const ids: string[] = [];
    for (let i = 0; i < 60; i++) {
      const r = await addRoute(`R${i}`, i + 1, { after: last });
      last = r.sortKey;
      ids.push(r.id);
    }
    const first = wrap(<MileageWidget />, '/');
    const picker = await screen.findByLabelText('Route');
    await waitFor(() => expect(within(picker).getAllByRole('option')).toHaveLength(60));
    await user.selectOptions(picker, ids[41]!);
    await user.type(screen.getByLabelText('Purpose'), 'Helped with the copier');
    await user.click(screen.getByRole('switch', { name: 'Round trip' }));
    await user.click(screen.getByRole('button', { name: 'Log for today' }));
    await waitFor(async () => expect(await liveTrips()).toHaveLength(1));
    expect((await liveTrips())[0]).toMatchObject({
      routeId: ids[41],
      miles: 84,
      roundTrip: true,
      purpose: 'Helped with the copier',
    });
    expect(screen.getByLabelText('Purpose')).toHaveValue('');
    first.unmount();
    wrap(<MileageWidget />, '/');
    expect(await screen.findByLabelText('Route')).toHaveValue(ids[41]);
  });
});

describe('Saved routes filter', () => {
  it('filters a long list and turns reordering off while filtering', async () => {
    const user = userEvent.setup();
    let last: string | null = null;
    for (const n of [
      'Home → Office',
      'Office → Clinic',
      'Clinic → Home',
      'A → B',
      'C → D',
      'E → F',
      'G → H',
      'I → J',
      'K → L',
    ]) {
      last = (await addRoute(n, 5, { after: last })).sortKey;
    }
    wrap(<MileagePage />);
    const filter = await screen.findByLabelText('Filter saved routes');
    await user.type(filter, 'home');
    const list = screen.getByRole('list', { name: 'Saved routes' });
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(2));
    expect(within(list).getByRole('button', { name: 'Move Clinic → Home up' })).toBeDisabled();
    await user.clear(filter);
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(9));
    expect(within(list).getByRole('button', { name: 'Move Clinic → Home up' })).toBeEnabled();
  });
});

describe('Mileage settings', () => {
  it('adds a year, validates and saves the rate', async () => {
    const user = userEvent.setup();
    wrap(<MileageSettings />, '/settings');
    expect(await screen.findByText(/Rates are optional/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add a year' }));
    const year = screen.getByLabelText('Year');
    await user.clear(year);
    await user.type(year, '2026');
    await user.type(screen.getByLabelText('Dollars per mile'), '0.7255');
    await user.click(screen.getByRole('button', { name: 'Save rates' }));
    expect(await screen.findByText(/like 0.7 or 0.725/)).toBeInTheDocument();
    expect(await reader.get('settings', mileageSettings.rates.key)).toBeUndefined();
    await user.clear(screen.getByLabelText('Dollars per mile'));
    await user.type(screen.getByLabelText('Dollars per mile'), '0.725');
    await user.click(screen.getByRole('button', { name: 'Save rates' }));
    await waitFor(async () =>
      expect((await reader.get('settings', mileageSettings.rates.key))?.value).toEqual({
        '2026': 0.725,
      }),
    );
    expect(await screen.findByText('Saved.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove 2026' }));
    await user.click(screen.getByRole('button', { name: 'Save rates' }));
    await waitFor(async () =>
      expect((await reader.get('settings', mileageSettings.rates.key))?.value).toEqual({}),
    );
  });
});

describe('Mileage search', () => {
  it('finds routes and trip purposes; never throws', async () => {
    await addRoute(NB, 32);
    await put('mileageTrips', {
      date: '2026-12-01',
      from: 'Home',
      to: 'Bank',
      purpose: 'Deposit',
      miles: 4,
    });
    const routes = await mileageSearchProvider.search('business', 10);
    expect(routes[0]).toMatchObject({ title: NB, href: '/mileage' });
    const trips = await mileageSearchProvider.search('depos', 10);
    expect(trips[0]).toMatchObject({ title: 'Home → Bank', href: '/mileage' });
    expect(await mileageSearchProvider.search('', 10)).toEqual([]);
    expect(await mileageSearchProvider.search('nothing here', 10)).toEqual([]);
  });
});
