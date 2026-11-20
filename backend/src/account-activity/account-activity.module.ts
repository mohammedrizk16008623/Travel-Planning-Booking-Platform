import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AccountActivityService } from './account-activity.service';
import {
  AccountActivity,
  AccountActivitySchema,
} from './schemas/account-activity.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AccountActivity.name, schema: AccountActivitySchema },
    ]),
  ],
  providers: [AccountActivityService],
  exports: [AccountActivityService],
})
export class AccountActivityModule {}
