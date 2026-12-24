/** The name people know a device by. Garmin's app calls itself just "Connect" in Apple Health. */
export function sourceName(source: { name: string; bundleIdentifier: string }): string {
  return source.bundleIdentifier.startsWith('com.garmin') ? 'Garmin Connect' : source.name;
}
