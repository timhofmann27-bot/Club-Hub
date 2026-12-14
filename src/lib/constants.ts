import type { EventFormData, DatePollFormData, EventType } from '../types';

export const EMPTY_EVENT_FORM: EventFormData = {
  title: '',
  date: '',
  location: '',
  meeting_point: '',
  description: '',
  response_deadline: '',
  type: 'event',
  route_link: '',
  recurrence_pattern: null,
  recurrence_until: null,
  calendar_alarms: null,
};

export const POLL_DEFAULT_OPTIONS: { proposed_date: string; location: string; meeting_point: string; type: EventType }[] = [
  { proposed_date: '', location: '', meeting_point: '', type: 'event' },
  { proposed_date: '', location: '', meeting_point: '', type: 'event' },
];

export const EMPTY_POLL_FORM: DatePollFormData = {
  title: '',
  description: '',
  options: POLL_DEFAULT_OPTIONS,
};

export const DAILY_POPUP_STORAGE_KEY = 'club-hub-daily-popup-shown';

export const URGENT_DEADLINE_SECONDS = 86400;

export const SWIPE_THRESHOLD_PX = 55;
export const SWIPE_MAX_DURATION_MS = 400;
export const SWIPE_VERTICAL_RATIO = 0.6;
