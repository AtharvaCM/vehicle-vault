import { compactRegistrationNumber, FuelType, VehicleType } from '@vehicle-vault/shared';
import { Transform, Type } from 'class-transformer';
import {
  Equals,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateVehicleDto {
  /** Made by a client that saves offline; sending the same create again is safe. */
  @IsOptional()
  @IsUUID()
  id?: string;

  // One spelling per plate (MH12DM0002), whatever spacing the client sent.
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? compactRegistrationNumber(value) : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  registrationNumber!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  make!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  model!: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  variant?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1900)
  @Max(2100)
  year!: number;

  @IsEnum(VehicleType)
  vehicleType!: VehicleType;

  @IsEnum(FuelType)
  fuelType!: FuelType;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  nickname?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  odometer!: number;

  @IsOptional()
  @IsString()
  catalogVariantId?: string;

  @IsOptional()
  @IsDateString()
  purchaseDate?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  purchasePrice?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  purchaseOdometer?: number | null;

  /**
   * Set only when the form was opened prefilled from a catalog intent. The raw
   * body value is kept rather than the implicit conversion's `Boolean(value)`,
   * which would turn the string `"false"` into `true`; anything but `true`
   * fails.
   */
  @IsOptional()
  @Transform(({ obj }: { obj: Record<string, unknown> }) => obj.fromCatalogIntent)
  @Equals(true)
  fromCatalogIntent?: true;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  engineOilGrade?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.1)
  @Max(50)
  engineOilLitres?: number | null;
}
