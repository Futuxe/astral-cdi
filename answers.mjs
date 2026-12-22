// A small arithmetic grammar for the command palette. Only numeric tokens,
// operators and parentheses are accepted. Input is never evaluated as code.
const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i;
const display = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 12, useGrouping: true });
function finite(n) {
  if (!Number.isFinite(n)) throw new RangeError('Outside the supported number range.');
  return n;
}
function format(n) {
  finite(n);
  if (n === 0) return '0';
  if (Math.abs(n) < 1e-8 || Math.abs(n) >= 1e15) return Number(n.toPrecision(12)).toExponential();
  return display.format(n);
}

export function calculate(source) {
  if (typeof source !== 'string' || source.length > 80) throw new RangeError('Use up to 80 characters.');
  let rest = source.trim().replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-');
  function eat(token) {
    if (!rest.startsWith(token)) return false;
    rest = rest.slice(token.length).trimStart();
    return true;
  }
  function primary() {
    let n;
    if (eat('(')) {
      n = sum();
      if (!eat(')')) throw new SyntaxError('Close the parenthesis.');
    } else {
      const match = rest.match(number);
      if (!match) throw new SyntaxError('Expected a number.');
      n = Number(match[0]);
      eat(match[0]);
    }
    finite(n);
    if (eat('%')) n /= 100;
    return n;
  }
  function factor() {
    if (eat('-')) return -factor();
    if (eat('+')) return factor();
    const base = primary();
    return eat('^') ? finite(base ** factor()) : base;
  }
  function product() {
    let value = factor();
    for (;;) {
      if (eat('*')) value = finite(value * factor());
      else if (eat('/')) {
        const d = factor();
        if (d === 0) throw new RangeError('Cannot divide by zero.');
        value = finite(value / d);
      } else return value;
    }
  }
  function sum() {
    let value = product();
    for (;;) {
      if (eat('+')) value = finite(value + product());
      else if (eat('-')) value = finite(value - product());
      else return value;
    }
  }
  const value = sum();
  if (rest) throw new SyntaxError('Use numbers, + − × ÷ ^ % and parentheses.');
  return format(value);
}

// Factors convert to the first unit in each dimension.
const groups = [
  { m: 1, cm: .01, mm: .001, km: 1000, in: .0254, ft: .3048, yd: .9144, mi: 1609.344 },
  { kg: 1, g: .001, mg: .000001, lb: .45359237, oz: .028349523125 },
  { s: 1, ms: .001, min: 60, h: 3600, day: 86400, week: 604800 },
  { 'km/h': 1, mph: 1.609344, 'm/s': 3.6 },
  { B: 1, KB: 1000, MB: 1e6, GB: 1e9, TB: 1e12, KiB: 1024, MiB: 1024**2, GiB: 1024**3, TiB: 1024**4 },
  { '°C': 1, '°F': 1, K: 1 }
];
const aliases = new Map(Object.entries({
  meter: 'm', meters: 'm', metres: 'm', metre: 'm', kilometers: 'km', kilometres: 'km', yards: 'yd',
  grams: 'g', gram: 'g', kilograms: 'kg', kilogram: 'kg', pound: 'lb', ounces: 'oz', ounce: 'oz',
  second: 's', milliseconds: 'ms', bytes: 'B', byte: 'B', gigabytes: 'GB', megabytes: 'MB',
  inches: 'in', inch: 'in', feet: 'ft', foot: 'ft', miles: 'mi', mile: 'mi', pounds: 'lb', lbs: 'lb',
  minutes: 'min', minute: 'min', hours: 'h', hour: 'h', seconds: 's', days: 'day', weeks: 'week',
  c: '°C', celsius: '°C', f: '°F', fahrenheit: '°F', kelvin: 'K', kph: 'km/h'
}));
for (const group of groups) for (const key of Object.keys(group)) aliases.set(key.toLowerCase(), key);

export function convert(input) {
  const match = input.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*([°a-z/]+)\s+(?:to|in)\s+([°a-z/]+)$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const from = aliases.get(match[2].toLowerCase()), to = aliases.get(match[3].toLowerCase());
  if (!from || !to) return null;
  const group = groups.find(factors => Object.hasOwn(factors, from));
  if (!Object.hasOwn(group, to)) throw new RangeError('Use compatible units.');
  let result;
  if (group === groups.at(-1)) {
    const celsius = from === 'K' ? amount - 273.15 : from === '°F' ? (amount - 32) / 1.8 : amount;
    if (celsius < -273.15 - 1e-10) throw new RangeError('Temperature is below absolute zero.');
    result = to === 'K' ? celsius + 273.15 : to === '°F' ? celsius * 1.8 + 32 : celsius;
    if (Math.abs(result) < 1e-12) result = 0;
  } else result = amount * group[from] / group[to];
  return format(result) + ' ' + to;
}

const zones = ['UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? [
  'America/New_York', 'Asia/Tokyo', 'Europe/London', 'Europe/Warsaw', 'Asia/Beirut'
])];
const normalize = s => s.replaceAll('_', ' ').toLowerCase().trim();
export const city = zone => zone.split('/').at(-1).replaceAll('_', ' ');
export function zoneFor(text) {
  const search = normalize(text);
  const exact = zones.find(zone => normalize(zone) === search);
  if (exact) return exact;
  const matches = zones.filter(zone => normalize(city(zone)) === search);
  return matches.length === 1 ? matches[0] : null;
}
export function findZones(input) {
  const query = normalize(input);
  return zones.filter(zone => normalize(zone).includes(query)).slice(0, 8);
}
const formats = new Map();
export function cityTime(zone, now = new Date()) {
  if (!formats.has(zone)) {
    formats.set(zone, new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, hour: '2-digit', minute: '2-digit', weekday: 'short',
      day: 'numeric', month: 'short', timeZoneName: 'shortOffset'
    }));
  }
  return formats.get(zone).format(now);
}

export function answerFor(input, now) {
  const query = input.trim();
  if (query.length > 80) return null;
  try {
    const time = query.match(/^(?:time in|what time is it in|clock in) (.+?)\??$/i);
    if (time) {
      const zone = zoneFor(time[1]);
      return zone ? { query: city(zone), result: cityTime(zone, now), zone } : { error: 'Search World clocks for a supported city.' };
    }
    if (query.startsWith('=')) return { query: query.slice(1).trim(), result: calculate(query.slice(1)) };
    const conversion = convert(query);
    if (conversion) return { query, result: conversion };
    if (/^[\d\s.()×÷*/^%+−-]+$/.test(query) && /\d/.test(query) && /[×÷*/^%+−-]/.test(query))
      return { query, result: calculate(query) };
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof RangeError) return { error: error.message };
  }
  return null;
}
