import { join } from 'node:path';
import PDFDocument from 'pdfkit';

import '../common/pdf-fonts';
import type { FlightTicket } from './flight-booking.view';
import type { localTime } from './flight-booking.rules';
import { PassengerType } from './flight-bookings.constants';

const NAME_FONT = join(__dirname, 'fonts', 'DejaVuSans.ttf');

function timeLabel(local: ReturnType<typeof localTime>): string {
  return `${local.date}  ${local.time} (UTC${local.utcOffset})`;
}

export function renderFlightTicket(ticket: FlightTicket): Promise<Buffer> {
  const reference = ticket.bookingReference ?? 'Unavailable';
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      info: { Title: `Flight e-ticket ${reference}` },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.font('Helvetica-Bold').fontSize(24).text('Flight e-ticket');
    doc.moveDown(0.35).fontSize(14).text(`Booking reference: ${reference}`);
    doc.font('Helvetica').fontSize(10).text(`Status: ${ticket.status}`);
    if (ticket.issuedAt) {
      doc.text(`Issued: ${ticket.issuedAt.toISOString().slice(0, 10)} (UTC)`);
    }
    doc.text(`Total paid: ${ticket.totalPaid.toFixed(2)} ${ticket.currency}`);

    doc.moveDown().font('Helvetica-Bold').fontSize(14).text('Flights');
    for (const flight of ticket.flights) {
      doc
        .moveDown(0.4)
        .font('Helvetica-Bold')
        .fontSize(12)
        .text(
          `${flight.flightNumber}  |  ${flight.origin.iata} to ${flight.destination.iata}`,
        );
      doc
        .font(NAME_FONT)
        .fontSize(10)
        .text(`${flight.airline.name}  /  ${flight.cabinClass}`);
      doc.font('Helvetica');
      doc.text(
        `Departure (${flight.origin.iata}): ${timeLabel(flight.departureLocal)}`,
      );
      doc.text(
        `Arrival (${flight.destination.iata}): ${timeLabel(flight.arrivalLocal)}`,
      );
      const { includedBags, maxKgPerBag } = flight.baggageAllowance;
      doc.text(
        `Included checked bags per seated passenger: ${includedBags} (max ${maxKgPerBag} kg each)`,
      );
      // FLT-28: seats picked on this flight.
      for (const { passengerIndex, seat } of flight.seats) {
        const passenger = ticket.passengers[passengerIndex];
        if (!passenger) continue;
        doc.font(NAME_FONT).text(`Seat ${seat}: ${passenger.name}`, {
          features: [],
        });
      }
      doc.font('Helvetica');
    }

    doc.moveDown().font('Helvetica-Bold').fontSize(14).text('Passengers');
    for (const passenger of ticket.passengers) {
      // Shape the whole name so right-to-left words keep their reading order.
      doc.moveDown(0.4).font(NAME_FONT).fontSize(11).text(passenger.name, {
        features: [],
      });
      doc
        .font('Helvetica')
        .fontSize(10)
        .text(
          `Ticket: ${passenger.ticketNumber ?? 'Unavailable'}  |  ${passenger.type}`,
        );
      doc.text(
        `Extra checked bags per flight: ${passenger.extraBags}${passenger.extraBagsWeightKg ? ` (${passenger.extraBagsWeightKg} kg in total)` : ''}`,
      );
    }
    doc.moveDown().fontSize(9).text('Times are local to each airport.');
    if (
      ticket.passengers.some(
        (passenger) => passenger.type === PassengerType.INFANT,
      )
    ) {
      doc.text('Infants travel on an adult lap and have no checked bags.');
    }
    doc.end();
  });
}
