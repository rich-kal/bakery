import request from 'supertest';

export const URL_PATH = '/api/public/orders';

export const orderBody = (overrides: Record<string, unknown> = {}) => ({
  pickupDate: '2031-03-05',
  pickupSlot: '06:30-09:00',
  items: [{ productId: 'neexistuje', quantity: 1 }],
  customerName: 'Jana Nováková',
  phone: '777 123 456',
  email: 'jana@example.cz',
  consent: true,
  ...overrides,
});

/** Každý požadavek z jiné „klientské“ IP (přes lokální proxy), aby testy nenarážely na throttler. */
let ipSeq = 0;
export const nextIp = () => {
  ipSeq += 1;
  return `198.51.${Math.floor(ipSeq / 250)}.${(ipSeq % 250) + 1}`;
};

/** POST objednávky jako by přišel přes Apache na 127.0.0.1 s danou IP klienta. */
export const postOrder = (server: Parameters<typeof request>[0], payload: unknown, ip = nextIp()) =>
  request(server)
    .post(URL_PATH)
    .set('X-Forwarded-For', ip)
    .send(payload as object);
