import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/stores/session-store';
import { jsonResponse, renderWithProviders, sampleMe } from '@/test/render';
import { BookingSheet } from './booking-sheet';

const service = (id: string, name: string, durationMinutes: number, price: string) => ({
  id,
  name,
  description: null,
  categoryId: null,
  durationMinutes,
  price,
  isActive: true,
  sortOrder: 0,
  branchPrices: [],
  addonServiceIds: [],
  resourceIds: [],
  createdAt: '',
  updatedAt: '',
});
const SERVICES = [
  service('svc-cut', 'Haircut', 30, '1500.00'),
  service('svc-colour', 'Colour', 60, '6000.00'),
];
const EMPLOYEES = [
  { id: 'emp-nimal', fullName: 'Nimal', branchId: 'b1', working: [] },
  { id: 'emp-kumari', fullName: 'Kumari', branchId: 'b1', working: [] },
];
const CUSTOMER = {
  id: 'cus-1',
  fullName: 'Amaya Perera',
  phone: '+94771234567',
  email: null,
  allergies: 'Latex',
  consent: { sms: false, whatsapp: false, email: false, updatedAt: null },
};

describe('BookingSheet', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const posted: unknown[] = [];

  /** Routes requests like the API would; POST /appointments answers `bookResponse`. */
  let bookResponse: () => Response;

  beforeEach(() => {
    posted.length = 0;
    bookResponse = () =>
      jsonResponse(201, {
        data: {
          id: 'apt-1',
          startsAt: '2030-01-07T04:30:00.000Z',
          customer: CUSTOMER,
          guestName: null,
        },
      });
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/services/bookable/b1'))
        return jsonResponse(200, { data: SERVICES });
      if (url.pathname.endsWith('/employees')) {
        return jsonResponse(200, {
          data: EMPLOYEES.map((e) => ({ ...e, serviceIds: [] })),
          meta: { page: 1, pageSize: 100, totalItems: 2, totalPages: 1 },
        });
      }
      if (url.pathname.endsWith('/customers')) {
        return jsonResponse(200, {
          data: [CUSTOMER],
          meta: { page: 1, pageSize: 6, totalItems: 1, totalPages: 1 },
        });
      }
      if (url.pathname.endsWith('/appointments') && init?.method === 'POST') {
        posted.push(JSON.parse(String(init.body)));
        return bookResponse();
      }
      return jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'Not found' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    useSessionStore.setState({
      status: 'authenticated',
      accessToken: 'tok',
      me: { ...sampleMe, permissions: ['appointments.create'] },
      branchId: null,
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  const renderSheet = () =>
    renderWithProviders(
      <BookingSheet
        open
        onClose={() => {}}
        branchId="b1"
        timeZone="Asia/Colombo"
        employees={EMPLOYEES}
        // A tapped calendar slot: 7 Jan 2030, 10:00 with Nimal.
        defaults={{ date: '2030-01-07', minute: 600, employeeId: 'emp-nimal' }}
      />,
    );

  async function fillBooking(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('Client'), 'Ama');
    await user.click(await screen.findByRole('button', { name: /Amaya Perera/ }));
    expect(screen.getByRole('note')).toHaveTextContent('Allergies: Latex');

    await waitFor(() =>
      expect(screen.getByRole('option', { name: /Haircut/ })).toBeInTheDocument(),
    );
    await user.selectOptions(screen.getByLabelText('Service 1'), 'svc-cut');
    await user.click(screen.getByRole('button', { name: 'Add another service' }));
    await user.selectOptions(screen.getByLabelText('Service 2'), 'svc-colour');
    await user.selectOptions(screen.getByLabelText('Staff for service 2'), 'emp-kumari');
  }

  it('books two services with two people back to back from the tapped time', async () => {
    const user = userEvent.setup();
    renderSheet();
    await fillBooking(user);
    expect(screen.getByText('1 h 30 min', { exact: false })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Book' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({
      branchId: 'b1',
      source: 'FRONT_DESK',
      customerId: 'cus-1',
      guestName: null,
      notes: null,
      allowOutsideAvailability: false,
      items: [
        // 10:00 in Colombo (+05:30) is 04:30 UTC; the colour follows the 30-minute cut.
        { serviceId: 'svc-cut', employeeId: 'emp-nimal', startsAt: '2030-01-07T04:30:00.000Z' },
        { serviceId: 'svc-colour', employeeId: 'emp-kumari', startsAt: '2030-01-07T05:00:00.000Z' },
      ],
    });
  }, 15_000); // many userEvent steps: ~1 s alone, slower when every package tests in parallel

  it('offers “Book anyway” outside opening hours, and never for a double booking', async () => {
    const user = userEvent.setup();
    bookResponse = () =>
      jsonResponse(422, {
        error: {
          code: 'UNPROCESSABLE',
          message: 'The branch is closed at that time',
          details: { _reason: ['OUTSIDE_BUSINESS_HOURS'] },
        },
      });
    renderSheet();
    await fillBooking(user);
    await user.click(screen.getByRole('button', { name: 'Book' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The branch is closed at that time');

    await user.click(screen.getByRole('button', { name: 'Book anyway' }));
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]).toMatchObject({ allowOutsideAvailability: true });

    bookResponse = () =>
      jsonResponse(409, {
        error: {
          code: 'CONFLICT',
          message: 'Nimal is already booked then',
          details: { _reason: ['SLOT_TAKEN'] },
        },
      });
    await user.click(screen.getByRole('button', { name: 'Book' }));
    expect(await screen.findByText('Nimal is already booked then')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Book anyway' })).not.toBeInTheDocument();
  });
});
