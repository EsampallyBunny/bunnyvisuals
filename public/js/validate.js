// Validation shared by the website and the server.
export const SERVICES = [
  'Short-form editing (Reels / Shorts)',
  'Long-form editing (YouTube)',
  'Color grading',
  'Transitions and motion',
  'Visual effects (VFX)',
  'Cinematic edit',
  'Automotive edit',
  'Other',
];

export const isUuid = (v) =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export function validateEnquiry(input = {}) {
  const clean = (v) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim() : '');
  const values = {
    name: clean(input.name),
    email: clean(input.email).toLowerCase(),
    phone: clean(input.phone),
    service: clean(input.service),
    details: clean(input.details),
  };
  const errors = {};
  if (values.name.length < 2 || values.name.length > 100) errors.name = 'Enter your name (2–100 characters).';
  if (values.email.length > 200 || !/^[^@\s<>(),;:"]+@[^@\s<>(),;:"]+\.[^@\s<>(),;:"]{2,}$/.test(values.email)) {
    errors.email = 'Enter a valid email address.';
  }
  const digits = values.phone.replace(/\D/g, '');
  if (!/^\+?[\d\s().-]+$/.test(values.phone) || digits.length < 7 || digits.length > 15 || values.phone.length > 30) {
    errors.phone = 'Enter a valid phone number, including country code if outside India.';
  }
  if (!SERVICES.includes(values.service)) errors.service = 'Choose a service.';
  if (values.details.length < 10 || values.details.length > 4000) {
    errors.details = 'Describe your project in 10–4000 characters.';
  }
  return { values, errors };
}
