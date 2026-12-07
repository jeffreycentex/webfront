import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudHail,
  CloudLightning,
  CloudRain,
  CloudRainWind,
  CloudSnow,
  CloudSun,
  Snowflake,
  Sun,
  type LucideIcon,
} from 'lucide-react';
import type { ColourKey } from '@webfront/shared';

export interface WeatherLook {
  label: string;
  icon: LucideIcon;
  colour: ColourKey;
}

/** WMO weather interpretation codes (as used by Open-Meteo) → a label, icon and colour. */
export function describeWeather(code: number | null): WeatherLook {
  switch (code) {
    case 0:
      return { label: 'Clear', icon: Sun, colour: 'amber' };
    case 1:
      return { label: 'Mainly clear', icon: Sun, colour: 'amber' };
    case 2:
      return { label: 'Partly cloudy', icon: CloudSun, colour: 'amber' };
    case 3:
      return { label: 'Overcast', icon: Cloud, colour: 'indigo' };
    case 45:
    case 48:
      return { label: 'Fog', icon: CloudFog, colour: 'indigo' };
    case 51:
    case 53:
    case 55:
      return { label: 'Drizzle', icon: CloudDrizzle, colour: 'blue' };
    case 56:
    case 57:
      return { label: 'Freezing drizzle', icon: CloudDrizzle, colour: 'cyan' };
    case 61:
      return { label: 'Light rain', icon: CloudRain, colour: 'blue' };
    case 63:
      return { label: 'Rain', icon: CloudRain, colour: 'blue' };
    case 65:
      return { label: 'Heavy rain', icon: CloudRainWind, colour: 'blue' };
    case 66:
    case 67:
      return { label: 'Freezing rain', icon: CloudHail, colour: 'cyan' };
    case 71:
      return { label: 'Light snow', icon: CloudSnow, colour: 'cyan' };
    case 73:
      return { label: 'Snow', icon: CloudSnow, colour: 'cyan' };
    case 75:
      return { label: 'Heavy snow', icon: Snowflake, colour: 'cyan' };
    case 77:
      return { label: 'Snow grains', icon: Snowflake, colour: 'cyan' };
    case 80:
      return { label: 'Showers', icon: CloudRain, colour: 'blue' };
    case 81:
      return { label: 'Heavy showers', icon: CloudRain, colour: 'blue' };
    case 82:
      return { label: 'Violent showers', icon: CloudRainWind, colour: 'blue' };
    case 85:
    case 86:
      return { label: 'Snow showers', icon: CloudSnow, colour: 'cyan' };
    case 95:
      return { label: 'Thunderstorm', icon: CloudLightning, colour: 'violet' };
    case 96:
    case 99:
      return { label: 'Thunderstorm with hail', icon: CloudLightning, colour: 'violet' };
    case 97:
      return { label: 'Heavy thunderstorm', icon: CloudLightning, colour: 'violet' };
    default:
      return { label: 'Unknown', icon: Cloud, colour: 'indigo' };
  }
}
