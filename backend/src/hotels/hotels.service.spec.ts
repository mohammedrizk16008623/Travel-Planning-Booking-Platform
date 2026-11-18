// Mock @nestjs/mongoose before importing anything that uses it to avoid Jest ESM errors
jest.mock('@nestjs/mongoose', () => ({
  Prop: () => () => {},
  Schema: () => () => {},
  SchemaFactory: {
    createForClass: () => ({
      index: jest.fn(),
    }),
  },
  InjectModel: () => () => {},
  getModelToken: (name: string) => `${name}Model`,
}));

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Model, Types } from 'mongoose';
import { HotelsService } from './hotels.service';
import { HotelDocument } from './schemas/hotel.schema';
import { RoomDocument, RoomType } from './schemas/room.schema';
import {
  AvailabilityRangeType,
  RoomAvailabilityDocument,
} from './schemas/room-availability.schema';

describe('HotelsService', () => {
  let service: HotelsService;

  const mockHotelId = new Types.ObjectId().toHexString();
  const mockRoomId = new Types.ObjectId().toHexString();
  const mockModeratorId = new Types.ObjectId().toHexString();
  const otherModeratorId = new Types.ObjectId().toHexString();

  const mockCitiesCollection = {
    findOne: jest.fn(),
  };

  const mockBookingsCursor = {
    toArray: jest.fn(),
  };

  const mockBookingsCollection = {
    find: jest.fn(() => mockBookingsCursor),
    findOne: jest.fn(),
  };

  const mockHotelFindById = jest.fn();
  const mockHotelFindByIdAndUpdate = jest.fn();
  const mockHotelFind = jest.fn();

  const mockRoomFindOne = jest.fn();
  const mockRoomFind = jest.fn();

  const mockAvailabilityFindOne = jest.fn();
  const mockAvailabilityFind = jest.fn();
  const mockAvailabilityCreate = jest.fn();
  const mockAvailabilityDeleteMany = jest.fn();
  const mockAvailabilityExists = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockBookingsCursor.toArray.mockResolvedValue([]);
    mockBookingsCollection.findOne.mockResolvedValue(null);
    mockCitiesCollection.findOne.mockResolvedValue({
      city_id: 'cairo',
      country_code: 'EG',
    });

    const HotelModelMock = function (dto: Record<string, unknown>) {
      return {
        ...dto,
        _id: new Types.ObjectId(mockHotelId),
        save: jest.fn().mockResolvedValue({
          _id: new Types.ObjectId(mockHotelId),
          ...dto,
        }),
      };
    } as unknown as Model<HotelDocument>;

    Object.assign(HotelModelMock, {
      findById: mockHotelFindById,
      findByIdAndUpdate: mockHotelFindByIdAndUpdate,
      find: mockHotelFind,
      db: {
        collection: jest.fn((name: string) => {
          if (name === 'cities') return mockCitiesCollection;
          if (name === 'hotelbookings') return mockBookingsCollection;
          return {};
        }),
      },
    });

    const RoomModelMock = function (dto: Record<string, unknown>) {
      return {
        ...dto,
        _id: new Types.ObjectId(mockRoomId),
        save: jest.fn().mockResolvedValue({
          _id: new Types.ObjectId(mockRoomId),
          ...dto,
        }),
      };
    } as unknown as Model<RoomDocument>;

    Object.assign(RoomModelMock, {
      findOne: mockRoomFindOne,
      find: mockRoomFind,
    });

    const AvailabilityModelMock = {
      findOne: mockAvailabilityFindOne,
      find: mockAvailabilityFind,
      create: mockAvailabilityCreate,
      deleteMany: mockAvailabilityDeleteMany,
      exists: mockAvailabilityExists,
    } as unknown as Model<RoomAvailabilityDocument>;

    service = new HotelsService(
      HotelModelMock,
      RoomModelMock,
      AvailabilityModelMock,
    );
  });

  describe('createHotel & updateHotel (HTL-01, GEN-12)', () => {
    it('should create a hotel with normalized cityId and countryCode', async () => {
      const res = await service.createHotel({
        name: 'Nile Ritz-Carlton',
        address: '1113 Corniche El Nil',
        cityId: '  CAIRO ',
        countryCode: ' eg ',
        description: '5-star luxury hotel',
        starClass: 5,
        amenities: ['WiFi', 'Pool'],
      });

      expect(res.cityId).toBe('cairo');
      expect(res.countryCode).toBe('EG');
    });

    it('should reject hotel creation if cityId/countryCode mismatches GEN-12 reference data', async () => {
      mockCitiesCollection.findOne.mockResolvedValue(null);

      await expect(
        service.createHotel({
          name: 'Invalid Hotel',
          address: '123 St',
          cityId: 'cairo',
          countryCode: 'FR',
          description: 'Test',
          starClass: 4,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject updateHotel with ForbiddenException if moderator is not assigned to the hotel', async () => {
      mockHotelFindById.mockResolvedValue({
        _id: new Types.ObjectId(mockHotelId),
        cityId: 'cairo',
        countryCode: 'EG',
        moderatorId: new Types.ObjectId(mockModeratorId),
      });

      await expect(
        service.updateHotel(
          mockHotelId,
          { name: 'Unauthorized Rename' },
          otherModeratorId,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow assigned moderator to update their hotel profile', async () => {
      mockHotelFindById.mockResolvedValue({
        _id: new Types.ObjectId(mockHotelId),
        cityId: 'cairo',
        countryCode: 'EG',
        moderatorId: new Types.ObjectId(mockModeratorId),
      });
      mockHotelFindByIdAndUpdate.mockResolvedValue({
        _id: new Types.ObjectId(mockHotelId),
        name: 'Updated Name',
      });

      const res = await service.updateHotel(
        mockHotelId,
        { name: 'Updated Name' },
        mockModeratorId,
      );
      expect(res.name).toBe('Updated Name');
    });
  });

  describe('getHotelDetails (HTL-02)', () => {
    it('should throw NotFoundException if hotel does not exist', async () => {
      mockHotelFindById.mockReturnValue({
        lean: jest.fn().mockResolvedValue(null),
      });

      await expect(service.getHotelDetails(mockHotelId)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should return hotel details without availableRooms when dates are omitted', async () => {
      mockHotelFindById.mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          _id: new Types.ObjectId(mockHotelId),
          name: 'Cairo Marriott',
        }),
      });

      const res = await service.getHotelDetails(mockHotelId);
      expect(res.name).toBe('Cairo Marriott');
      expect(res).not.toHaveProperty('availableRooms');
    });
  });

  describe('addRoom, updateRoom & deleteRoom (HTL-03, HTL-05, HTL-06)', () => {
    beforeEach(() => {
      mockHotelFindById.mockResolvedValue({
        _id: new Types.ObjectId(mockHotelId),
        moderatorId: new Types.ObjectId(mockModeratorId),
      });
    });

    it('should throw ConflictException if roomNumber already exists in the same hotel (HTL-03)', async () => {
      mockRoomFindOne.mockResolvedValue({ roomNumber: '101' });

      await expect(
        service.addRoom(
          mockHotelId,
          {
            roomNumber: '101',
            type: RoomType.DOUBLE,
            beds: 2,
            maxOccupancy: 2,
            pricePerNight: 150,
          },
          mockModeratorId,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('should reject deactivating a room if it has overlapping Confirmed/Pending reservations (HTL-06)', async () => {
      mockRoomFindOne.mockResolvedValue({
        _id: new Types.ObjectId(mockRoomId),
        hotelId: new Types.ObjectId(mockHotelId),
        isActive: true,
      });
      mockBookingsCursor.toArray.mockResolvedValue([
        { _id: new Types.ObjectId(), status: 'Confirmed' },
      ]);

      await expect(
        service.updateRoom(
          mockHotelId,
          mockRoomId,
          { isActive: false },
          mockModeratorId,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('should reject deleting a room that has previously been reserved (HTL-06)', async () => {
      mockRoomFindOne.mockResolvedValue({
        _id: new Types.ObjectId(mockRoomId),
        hotelId: new Types.ObjectId(mockHotelId),
        hasBeenReserved: true,
      });

      await expect(
        service.deleteRoom(mockHotelId, mockRoomId, mockModeratorId),
      ).rejects.toThrow(ConflictException);
    });

    it('should delete a room that has never been reserved (HTL-06)', async () => {
      const deleteOneMock = jest.fn().mockResolvedValue(true);
      mockRoomFindOne.mockResolvedValue({
        _id: new Types.ObjectId(mockRoomId),
        hotelId: new Types.ObjectId(mockHotelId),
        hasBeenReserved: false,
        deleteOne: deleteOneMock,
      });

      const res = await service.deleteRoom(
        mockHotelId,
        mockRoomId,
        mockModeratorId,
      );
      expect(mockAvailabilityDeleteMany).toHaveBeenCalled();
      expect(deleteOneMock).toHaveBeenCalled();
      expect(res.message).toContain('deleted');
    });
  });

  describe('Room Availability & Calendar (HTL-04, HTL-06, HTL-08)', () => {
    beforeEach(() => {
      mockHotelFindById.mockResolvedValue({
        _id: new Types.ObjectId(mockHotelId),
        moderatorId: new Types.ObjectId(mockModeratorId),
      });
      mockRoomFindOne.mockResolvedValue({
        _id: new Types.ObjectId(mockRoomId),
        hotelId: new Types.ObjectId(mockHotelId),
        isActive: true,
      });
    });

    it('should reject overlapping BOOKABLE availability ranges (HTL-04)', async () => {
      mockAvailabilityFindOne.mockResolvedValue({
        _id: new Types.ObjectId(),
        type: AvailabilityRangeType.BOOKABLE,
      });

      await expect(
        service.addRoomAvailability(
          mockHotelId,
          mockRoomId,
          { startDate: '2027-06-01', endDate: '2027-06-15' },
          mockModeratorId,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('should reject blocking dates if a Confirmed or Pending Payment booking overlaps (HTL-06)', async () => {
      mockBookingsCursor.toArray.mockResolvedValue([
        { bookingReference: 'HTL-REF-123', status: 'Confirmed' },
      ]);

      await expect(
        service.updateRoomAvailability(
          mockHotelId,
          mockRoomId,
          {
            type: AvailabilityRangeType.BLOCKED,
            startDate: '2027-06-05',
            endDate: '2027-06-10',
            reason: 'Maintenance',
          },
          mockModeratorId,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('should return Booked status with reservation reference in getHotelAvailabilityCalendar (HTL-08)', async () => {
      mockRoomFind.mockReturnValue({
        lean: jest.fn().mockResolvedValue([
          {
            _id: new Types.ObjectId(mockRoomId),
            roomNumber: '101',
            type: RoomType.DOUBLE,
            isActive: true,
          },
        ]),
      });
      mockBookingsCursor.toArray.mockResolvedValue([
        { bookingReference: 'BOOK-999', status: 'Confirmed' },
      ]);
      mockAvailabilityFind.mockReturnValue({
        lean: jest.fn().mockResolvedValue([]),
      });
      mockAvailabilityFindOne.mockReturnValue({
        lean: jest
          .fn()
          .mockResolvedValue({ type: AvailabilityRangeType.BOOKABLE }),
      });

      const cal = await service.getHotelAvailabilityCalendar(
        mockHotelId,
        '2027-06-01',
        '2027-06-05',
        mockModeratorId,
      );

      expect(cal).toHaveLength(1);
      expect(cal[0].status).toBe('Booked');
      expect(cal[0].reservationReferences).toContain('BOOK-999');
    });
  });

  describe('updatePolicies (HTL-09, HTL-10)', () => {
    beforeEach(() => {
      mockHotelFindById.mockResolvedValue({
        _id: new Types.ObjectId(mockHotelId),
        moderatorId: new Types.ObjectId(mockModeratorId),
      });
    });

    it('should reject duplicate daysBeforeCheckIn thresholds in cancellation tiers (HTL-10)', async () => {
      await expect(
        service.updatePolicies(
          mockHotelId,
          {
            checkInTime: '14:00',
            checkOutTime: '11:00',
            cancellationTiers: [
              { daysBeforeCheckIn: 7, refundPercentage: 100 },
              { daysBeforeCheckIn: 7, refundPercentage: 50 },
            ],
          },
          mockModeratorId,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should sort cancellation tiers descending by daysBeforeCheckIn and save policy', async () => {
      mockHotelFindByIdAndUpdate.mockImplementation(
        (_id: string, update: { $set: unknown }) =>
          Promise.resolve(update.$set),
      );

      const res = (await service.updatePolicies(
        mockHotelId,
        {
          checkInTime: '15:00',
          checkOutTime: '12:00',
          cancellationTiers: [
            { daysBeforeCheckIn: 2, refundPercentage: 50 },
            { daysBeforeCheckIn: 10, refundPercentage: 100 },
          ],
        },
        mockModeratorId,
      )) as unknown as {
        policy: { cancellationTiers: Array<{ daysBeforeCheckIn: number }> };
      };

      expect(res.policy.cancellationTiers[0].daysBeforeCheckIn).toBe(10);
      expect(res.policy.cancellationTiers[1].daysBeforeCheckIn).toBe(2);
    });
  });

  describe('searchHotels & getAvailableRoomsForHotel (HTL-11, HTL-12, HTL-15)', () => {
    it('should reject search if checkOut <= checkIn', async () => {
      await expect(
        service.searchHotels({
          cityId: 'cairo',
          checkIn: '2027-08-10',
          checkOut: '2027-08-05',
          guests: 2,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should return matching hotels with cheapestRoomPricePerNight and pagination (HTL-11, HTL-12)', async () => {
      mockHotelFind.mockReturnValue({
        lean: jest.fn().mockResolvedValue([
          {
            _id: new Types.ObjectId(mockHotelId),
            name: 'Cairo Nile Hotel',
            cityId: 'cairo',
            countryCode: 'EG',
            isActive: true,
            averageRating: 4.5,
            ratingsCount: 12,
          },
        ]),
      });

      mockHotelFindById.mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          _id: new Types.ObjectId(mockHotelId),
          isActive: true,
        }),
      });

      mockRoomFind.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([
            {
              _id: new Types.ObjectId(mockRoomId),
              roomNumber: '101',
              type: RoomType.DOUBLE,
              beds: 2,
              maxOccupancy: 3,
              pricePerNight: 120,
              isActive: true,
            },
          ]),
        }),
      });

      mockAvailabilityExists
        .mockResolvedValueOnce({ _id: new Types.ObjectId() })
        .mockResolvedValueOnce(null);

      const result = await service.searchHotels({
        cityId: 'cairo',
        checkIn: '2027-08-01',
        checkOut: '2027-08-05',
        guests: 2,
        rooms: 1,
        minPrice: 100,
        maxPrice: 200,
        minRating: 4,
        sortBy: 'price',
        sortOrder: 'asc',
        page: 1,
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].cheapestRoomPricePerNight).toBe(120);
      expect(result.items[0].nights).toBe(4);
      expect(result.meta.totalItems).toBe(1);
      expect(result.meta.pageSize).toBe(10);
    });

    describe('guest capacity uses only the requested number of rooms (HTL-11)', () => {
      beforeEach(() => {
        mockHotelFind.mockReturnValue({
          lean: jest.fn().mockResolvedValue([
            {
              _id: new Types.ObjectId(mockHotelId),
              name: 'Two Doubles Hotel',
              isActive: true,
            },
          ]),
        });
        mockHotelFindById.mockReturnValue({
          lean: jest.fn().mockResolvedValue({
            _id: new Types.ObjectId(mockHotelId),
            isActive: true,
          }),
        });
        // Two free rooms that each hold 2 guests.
        mockRoomFind.mockReturnValue({
          sort: jest.fn().mockReturnValue({
            lean: jest.fn().mockResolvedValue(
              ['101', '102'].map((roomNumber) => ({
                _id: new Types.ObjectId(),
                roomNumber,
                type: RoomType.DOUBLE,
                beds: 1,
                maxOccupancy: 2,
                pricePerNight: 100,
                isActive: true,
              })),
            ),
          }),
        });
        // Every room has a covering BOOKABLE window and no BLOCKED range.
        mockAvailabilityExists.mockImplementation(
          (filter: { type: AvailabilityRangeType }) =>
            Promise.resolve(
              filter.type === AvailabilityRangeType.BOOKABLE
                ? { _id: new Types.ObjectId() }
                : null,
            ),
        );
      });

      it('should not match 1 room for 4 guests when no single room holds 4', async () => {
        const result = await service.searchHotels({
          cityId: 'cairo',
          checkIn: '2027-08-01',
          checkOut: '2027-08-05',
          guests: 4,
          rooms: 1,
        });
        expect(result.items).toHaveLength(0);
      });

      it('should match 2 rooms for 4 guests when the two rooms together hold 4', async () => {
        const result = await service.searchHotels({
          cityId: 'cairo',
          checkIn: '2027-08-01',
          checkOut: '2027-08-05',
          guests: 4,
          rooms: 2,
        });
        expect(result.items).toHaveLength(1);
        expect(result.items[0].availableRoomCount).toBe(2);
      });
    });
  });

  describe('malformed ids are rejected with 400 instead of 500', () => {
    beforeEach(() => {
      mockHotelFindById.mockResolvedValue({
        _id: new Types.ObjectId(mockHotelId),
        moderatorId: new Types.ObjectId(mockModeratorId),
      });
    });

    it('should reject a malformed roomId in updateRoom', async () => {
      await expect(
        service.updateRoom(mockHotelId, 'abc', { beds: 2 }, mockModeratorId),
      ).rejects.toThrow(BadRequestException);
      expect(mockRoomFindOne).not.toHaveBeenCalled();
    });

    it('should reject a malformed roomId in deleteRoom', async () => {
      await expect(
        service.deleteRoom(mockHotelId, 'not-an-id', mockModeratorId),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject a malformed roomId in updateRoomAvailability', async () => {
      await expect(
        service.updateRoomAvailability(
          mockHotelId,
          '123',
          {
            type: AvailabilityRangeType.BLOCKED,
            startDate: '2027-06-05',
            endDate: '2027-06-10',
          },
          mockModeratorId,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject a malformed hotelId in getAvailableRoomsForHotel', async () => {
      await expect(
        service.getAvailableRoomsForHotel('abc', '2027-08-01', '2027-08-05'),
      ).rejects.toThrow(BadRequestException);
      expect(mockHotelFindById).not.toHaveBeenCalled();
    });
  });

  describe("updating a BOOKABLE range keeps the room's other ranges (HTL-05)", () => {
    const replacedRangeId = new Types.ObjectId();

    beforeEach(() => {
      mockHotelFindById.mockResolvedValue({
        _id: new Types.ObjectId(mockHotelId),
        moderatorId: new Types.ObjectId(mockModeratorId),
      });
      mockRoomFindOne.mockResolvedValue({
        _id: new Types.ObjectId(mockRoomId),
        hotelId: new Types.ObjectId(mockHotelId),
        isActive: true,
      });
      // Only the June range overlaps the new dates; other ranges are not returned.
      mockAvailabilityFind.mockReturnValue({
        lean: jest.fn().mockResolvedValue([
          {
            _id: replacedRangeId,
            type: AvailabilityRangeType.BOOKABLE,
            startDate: new Date('2027-06-01T00:00:00.000Z'),
            endDate: new Date('2027-06-30T00:00:00.000Z'),
          },
        ]),
      });
      mockAvailabilityCreate.mockImplementation((doc: unknown) =>
        Promise.resolve(doc),
      );
    });

    it('should delete only the overlapping range and create the new one', async () => {
      await service.updateRoomAvailability(
        mockHotelId,
        mockRoomId,
        {
          type: AvailabilityRangeType.BOOKABLE,
          startDate: '2027-06-01',
          endDate: '2027-07-15',
        },
        mockModeratorId,
      );

      expect(mockAvailabilityDeleteMany).toHaveBeenCalledWith({
        _id: { $in: [replacedRangeId] },
      });
      expect(mockAvailabilityCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          type: AvailabilityRangeType.BOOKABLE,
          startDate: new Date('2027-06-01T00:00:00.000Z'),
          endDate: new Date('2027-07-15T00:00:00.000Z'),
        }),
      );
    });

    it('should reject shrinking a range so a Confirmed reservation falls outside it', async () => {
      mockBookingsCursor.toArray.mockResolvedValue([
        {
          status: 'Confirmed',
          checkInDate: new Date('2027-06-20T00:00:00.000Z'),
          checkOutDate: new Date('2027-06-25T00:00:00.000Z'),
        },
      ]);

      await expect(
        service.updateRoomAvailability(
          mockHotelId,
          mockRoomId,
          {
            type: AvailabilityRangeType.BOOKABLE,
            startDate: '2027-06-01',
            endDate: '2027-06-15',
          },
          mockModeratorId,
        ),
      ).rejects.toThrow(ConflictException);
      expect(mockAvailabilityDeleteMany).not.toHaveBeenCalled();
    });
  });
});
