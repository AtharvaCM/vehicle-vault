import { VehicleType } from '@vehicle-vault/shared';

import { catalogNames, catalogTypes, suggestions } from './catalog';

const { Car, SUV, Motorcycle } = VehicleType;

it('looks for a car among SUVs too, and keeps where each was found', () => {
  expect(catalogTypes(Car)).toEqual([Car, SUV]);
  expect(catalogTypes(Motorcycle)).toEqual([Motorcycle]);
  expect(
    catalogNames([
      {
        vehicleType: Car,
        answer: [
          { id: '1', name: 'Verna' },
          { id: '2', name: 'i20' },
        ],
      },
      {
        vehicleType: SUV,
        answer: [
          { id: '3', name: 'Creta' },
          { id: '4', name: 'I20' },
        ],
      },
    ]),
  ).toEqual([
    { name: 'Creta', vehicleType: SUV },
    { name: 'i20', vehicleType: Car },
    { name: 'Verna', vehicleType: Car },
  ]);
});

it('suggests what starts with the text first, and nothing once it is whole', () => {
  const names = ['Bajaj', 'Hero', 'Royal Enfield', 'Yamaha'].map((name) => ({
    name,
    vehicleType: Motorcycle,
  }));
  const fitting = (typed: string) => suggestions(names, typed).map(({ name }) => name);
  expect(fitting('ya')).toEqual(['Yamaha', 'Royal Enfield']);
  expect(fitting('e')).toEqual(['Hero', 'Royal Enfield']);
  expect(fitting(' hero ')).toEqual([]);
  expect(fitting('zz')).toEqual([]);
});
