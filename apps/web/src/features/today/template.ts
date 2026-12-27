import type { ForecastDay, TemperatureUnit, WeatherLocation } from '@webfront/shared';
import { compareDayItems, itemsByDay, type DayItem } from '../calendar/dates';
import { timeLabel } from '../calendar/format';
import type { CalendarEvent } from '../calendar/model';
import { fetchForecast } from '../weather/api';
import { describeWeather } from '../weather/codes';
import { longDate } from './dates';

/**
 * The first text of a new journal entry: the date, that day's forecast and calendar, an
 * optional prompt. Written once when the entry is created (a record of how the day looked),
 * never updated afterwards.
 */

export interface TemplateInput {
  date: string;
  weather: { day: ForecastDay; unit: TemperatureUnit; place: string } | null;
  events: readonly DayItem<CalendarEvent>[];
  prompt: string;
  locale?: string;
}

const round = (n: number) => Math.round(n);

export function weatherLine(w: NonNullable<TemplateInput['weather']>): string {
  const u = w.unit === 'fahrenheit' ? '°F' : '°C';
  const parts = [describeWeather(w.day.code).label];
  if (w.day.max !== null) parts.push(`high ${round(w.day.max)}${u}`);
  if (w.day.min !== null) parts.push(`low ${round(w.day.min)}${u}`);
  if (w.day.precipitation !== null && w.day.precipitation > 0) {
    parts.push(`${round(w.day.precipitation)}% chance of rain`);
  }
  return `**Weather** (${w.place}): ${parts.join(', ')}`;
}

/** Markdown-safe single line (no leading list or heading markers, no line breaks). */
function inline(s: string): string {
  return s
    .replace(/[\r\n]+/g, ' ')
    .replace(/([\\`*_[\]<>])/g, '\\$1')
    .trim();
}

export function buildTemplate(input: TemplateInput): string {
  const lines = [`# ${longDate(input.date, input.locale)}`, ''];
  if (input.weather) lines.push(weatherLine(input.weather), '');
  if (input.events.length > 0) {
    lines.push('**Calendar**', '');
    for (const item of [...input.events].sort(compareDayItems)) {
      lines.push(`- ${timeLabel(item)}: ${inline(item.event.title) || 'Untitled'}`);
    }
    lines.push('');
  }
  if (input.prompt.trim()) lines.push(`*${inline(input.prompt)}*`, '');
  lines.push('');
  return lines.join('\n');
}

export interface GatherOptions {
  date: string;
  includeWeather: boolean;
  includeCalendar: boolean;
  prompt: string;
  /** From the weather settings; null when weather is off or has no location. */
  location: WeatherLocation | null;
  unit: TemperatureUnit;
  events: readonly CalendarEvent[];
  online: boolean;
}

/**
 * Collect the template's data. The forecast covers today and the next few days only, so a
 * backfilled or far-future entry gets no weather line; any failure just leaves a line out.
 */
export async function gatherTemplate(o: GatherOptions): Promise<string> {
  let weather: TemplateInput['weather'] = null;
  if (o.includeWeather && o.location && o.online) {
    try {
      const f = await fetchForecast(o.location, o.unit, AbortSignal.timeout(5000));
      const day = f.days.find((d) => d.date === o.date);
      if (day) weather = { day, unit: f.unit, place: o.location.name };
    } catch {
      weather = null;
    }
  }
  const events = o.includeCalendar ? (itemsByDay(o.events, o.date, o.date).get(o.date) ?? []) : [];
  return buildTemplate({ date: o.date, weather, events, prompt: o.prompt });
}
