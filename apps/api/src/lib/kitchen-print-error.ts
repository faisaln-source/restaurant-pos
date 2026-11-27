export class KitchenPrinterConfigurationError extends Error {}

export function kitchenPrinterConfigurationIssue(name: string): string | null {
  if (!name.trim()) return 'No kitchen printer is configured. Choose one under More options → Printers.';
  if (/Microsoft Print to PDF|Microsoft XPS Document Writer|OneNote|^Fax$/i.test(name)) {
    return `“${name}” is a virtual printer. Select a physical kitchen printer for automatic tickets.`;
  }
  return null;
}

export function kitchenPrintFailure(error: unknown, savedMessage: string): string {
  let reason = 'Kitchen printing failed. Check the printer and queue, then reprint from Kitchen.';
  if (error instanceof KitchenPrinterConfigurationError) reason = error.message;
  else if (error instanceof Error && error.message.includes('Selected printer is unavailable')) reason = 'The selected kitchen printer is unavailable. Reconnect it or select an installed printer.';
  else if (error instanceof Error && error.message.includes('Printer service timed out')) reason = 'Kitchen printing timed out. Check the printer queue before reprinting.';
  return `${savedMessage} ${reason}`;
}
