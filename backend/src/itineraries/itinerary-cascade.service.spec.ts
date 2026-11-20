import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';

import { ItineraryCascadeService } from './itinerary-cascade.service';
import { Activity } from './schemas/activity.schema';
import { BudgetEntry } from './schemas/budget-entry.schema';
import { TransportCost } from './schemas/transport-cost.schema';
import { ImageStorageService } from './storage/image-storage.service';
import { FAKE_SESSION } from './testing/fake-transaction';
import { mockQuery } from './testing/mock-query';
import { ItineraryBooking } from './schemas/itinerary-booking.schema';

/** ITN-27 booking links: none in these tests. */
const bookingLinkModelMock = {
  find: jest.fn(() => mockQuery([])),
  deleteMany: jest.fn(() => mockQuery({ deletedCount: 0 })),
};

describe('ItineraryCascadeService', () => {
  let service: ItineraryCascadeService;
  const findQuery = mockQuery([
    { images: [{ fileName: 'a.png' }, { fileName: 'b.jpg' }] },
    { images: [] },
    { images: [{ fileName: 'c.png' }] },
  ]);
  const deleteQuery = mockQuery({ deletedCount: 3 });
  const activityModel = {
    find: jest.fn(() => findQuery),
    deleteMany: jest.fn(() => deleteQuery),
  };
  const budgetDelete = mockQuery({ deletedCount: 2 });
  const transportDelete = mockQuery({ deletedCount: 1 });
  const budgetEntryModel = { deleteMany: jest.fn(() => budgetDelete) };
  const transportCostModel = { deleteMany: jest.fn(() => transportDelete) };
  const imageStorage = { remove: jest.fn(() => Promise.resolve()) };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ItineraryCascadeService,
        { provide: `${Activity.name}Model`, useValue: activityModel },
        { provide: `${BudgetEntry.name}Model`, useValue: budgetEntryModel },
        {
          provide: `${ItineraryBooking.name}Model`,
          useValue: bookingLinkModelMock,
        },
        {
          provide: `${TransportCost.name}Model`,
          useValue: transportCostModel,
        },
        { provide: ImageStorageService, useValue: imageStorage },
      ],
    }).compile();
    service = moduleRef.get(ItineraryCascadeService);
  });

  it("deleteForDay deletes only that day's activities, budgets and transport costs, inside the session", async () => {
    const itineraryId = new Types.ObjectId();
    const dayId = new Types.ObjectId();

    const files = await service.deleteForDay(itineraryId, dayId, FAKE_SESSION);

    expect(activityModel.find).toHaveBeenCalledWith({ itineraryId, dayId });
    expect(activityModel.deleteMany).toHaveBeenCalledWith({
      itineraryId,
      dayId,
    });
    expect(findQuery.session).toHaveBeenCalledWith(FAKE_SESSION);
    expect(deleteQuery.session).toHaveBeenCalledWith(FAKE_SESSION);
    // ITN-14 / ITN-16: the day's budget entries and transport costs too.
    expect(budgetEntryModel.deleteMany).toHaveBeenCalledWith({
      itineraryId,
      dayId,
    });
    expect(transportCostModel.deleteMany).toHaveBeenCalledWith({
      itineraryId,
      dayId,
    });
    expect(budgetDelete.session).toHaveBeenCalledWith(FAKE_SESSION);
    // ITN-27: the day's booking LINKS go too (the bookings themselves stay).
    expect(bookingLinkModelMock.deleteMany).toHaveBeenCalledWith({
      itineraryId,
      dayId,
    });
    expect(transportDelete.session).toHaveBeenCalledWith(FAKE_SESSION);
    // Returns file names; it does NOT delete files itself (that happens
    // only after the transaction commits).
    expect(files).toEqual(['a.png', 'b.jpg', 'c.png']);
    expect(imageStorage.remove).not.toHaveBeenCalled();
  });

  it('deleteForItinerary deletes all activities, budgets and transport costs of the itinerary', async () => {
    const itineraryId = new Types.ObjectId();

    await service.deleteForItinerary(itineraryId, FAKE_SESSION);

    expect(activityModel.deleteMany).toHaveBeenCalledWith({ itineraryId });
    expect(budgetEntryModel.deleteMany).toHaveBeenCalledWith({ itineraryId });
    expect(transportCostModel.deleteMany).toHaveBeenCalledWith({
      itineraryId,
    });
    expect(deleteQuery.session).toHaveBeenCalledWith(FAKE_SESSION);
  });

  it('removeFiles hands the names to storage', async () => {
    await service.removeFiles(['a.png']);
    expect(imageStorage.remove).toHaveBeenCalledWith(['a.png']);
  });
});
