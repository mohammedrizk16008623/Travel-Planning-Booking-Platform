import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';

import { ItineraryCascadeService } from './itinerary-cascade.service';
import { Activity } from './schemas/activity.schema';
import { ImageStorageService } from './storage/image-storage.service';
import { FAKE_SESSION } from './testing/fake-transaction';
import { mockQuery } from './testing/mock-query';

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
  const imageStorage = { remove: jest.fn(() => Promise.resolve()) };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ItineraryCascadeService,
        { provide: `${Activity.name}Model`, useValue: activityModel },
        { provide: ImageStorageService, useValue: imageStorage },
      ],
    }).compile();
    service = moduleRef.get(ItineraryCascadeService);
  });

  it("deleteForDay deletes only that day's activities, inside the session", async () => {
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
    // Returns file names; it does NOT delete files itself (that happens
    // only after the transaction commits).
    expect(files).toEqual(['a.png', 'b.jpg', 'c.png']);
    expect(imageStorage.remove).not.toHaveBeenCalled();
  });

  it('deleteForItinerary deletes all activities of the itinerary', async () => {
    const itineraryId = new Types.ObjectId();

    await service.deleteForItinerary(itineraryId, FAKE_SESSION);

    expect(activityModel.deleteMany).toHaveBeenCalledWith({ itineraryId });
    expect(deleteQuery.session).toHaveBeenCalledWith(FAKE_SESSION);
  });

  it('removeFiles hands the names to storage', async () => {
    await service.removeFiles(['a.png']);
    expect(imageStorage.remove).toHaveBeenCalledWith(['a.png']);
  });
});
