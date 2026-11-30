import { describe, expect, it } from 'vitest';
import {
  buildOrderCityAlertEmail,
  countScreenCities,
  matchOrderCityAlert,
  orderCityAlertDecision,
} from '@/lib/order-city-alert';

function cities(...pairs: Array<[string, number]>) {
  return pairs.map(([city, count]) => ({ city, count }));
}

describe('matchOrderCityAlert', () => {
  it('siunčia, kai Vilniaus nėra, o Kaunas ir Klaipėda paimti', () => {
    const match = matchOrderCityAlert(cities(['Kaunas', 2], ['Klaipėda', 1]));
    expect(match?.rule).toBe('no-vilnius');
    expect(match?.siauliai).toBe(0);
  });

  it('tą patį laišką pažymi, kai kartu paimti ir Šiauliai', () => {
    const match = matchOrderCityAlert(
      cities(['Kaunas', 3], ['Klaipėda', 1], ['Šiauliai', 1], ['Panevėžys', 2])
    );
    expect(match).toMatchObject({ rule: 'no-vilnius', siauliai: 1 });
  });

  it('tyli, kai Vilniaus nėra ir Kaune tik vienas ar du, be Klaipėdos', () => {
    expect(matchOrderCityAlert(cities(['Kaunas', 1]))).toBeNull();
    expect(matchOrderCityAlert(cities(['Kaunas', 2]))).toBeNull();
    expect(matchOrderCityAlert(cities(['Klaipėda', 2], ['Šiauliai', 2]))).toBeNull();
  });

  it('siunčia, kai Kaune nemažai, o Vilniaus nėra arba yra 1–2', () => {
    expect(matchOrderCityAlert(cities(['Kaunas', 14]))).toMatchObject({
      rule: 'kaunas-heavy',
      vilnius: 0,
      kaunas: 14,
    });
    expect(
      matchOrderCityAlert(cities(['Vilnius', 2], ['Kaunas', 8]))?.rule
    ).toBe('kaunas-heavy');
    expect(
      matchOrderCityAlert(cities(['Vilnius', 1], ['Kaunas', 3]))?.rule
    ).toBe('kaunas-heavy');
  });

  it('siunčia, kai Vilniuje 1 arba 2, o Kaune ir Klaipėdoje abiejuose daugiau', () => {
    expect(
      matchOrderCityAlert(cities(['Vilnius', 1], ['Kaunas', 2], ['Klaipėda', 2]))?.rule
    ).toBe('vilnius-small');
    expect(
      matchOrderCityAlert(cities(['Vilnius', 2], ['Kaunas', 4], ['Klaipėda', 3]))?.rule
    ).toBe('vilnius-small');
  });

  it('tyli, kai Kaune tik 2 ir Klaipėda ne didesnė už Vilnių', () => {
    expect(
      matchOrderCityAlert(cities(['Vilnius', 2], ['Kaunas', 2], ['Klaipėda', 2]))
    ).toBeNull();
  });

  it('Kaune 4 ir Vilniuje 2 siunčia, net jei Klaipėda ne didesnė', () => {
    expect(
      matchOrderCityAlert(cities(['Vilnius', 2], ['Kaunas', 4], ['Klaipėda', 2]))?.rule
    ).toBe('kaunas-heavy');
  });

  it('tyli, kai Vilniuje daugiau negu 2', () => {
    expect(
      matchOrderCityAlert(cities(['Vilnius', 3], ['Kaunas', 10], ['Klaipėda', 8]))
    ).toBeNull();
  });
});

describe('orderCityAlertDecision', () => {
  it('palaukia ekranų ir praleidžia testą', () => {
    expect(
      orderCityAlertDecision({
        isTest: false,
        screenCount: 0,
        unresolvedScreens: 0,
        counts: [],
      })
    ).toBe('wait');
    expect(
      orderCityAlertDecision({
        isTest: true,
        screenCount: 2,
        unresolvedScreens: 0,
        counts: cities(['Kaunas', 1], ['Klaipėda', 1]),
      })
    ).toBe('skip');
  });

  it('patvirtinimas sprendimui nerūpi', () => {
    const counts = countScreenCities([
      { city: 'Kaunas' },
      { city: 'Klaipeda' },
    ]);
    expect(
      orderCityAlertDecision({
        isTest: false,
        screenCount: 2,
        unresolvedScreens: 0,
        counts,
      })
    ).toBe('send');
  });
});

describe('buildOrderCityAlertEmail', () => {
  it('į temą įrašo taisyklę, klientą ir sąskaitą', () => {
    const email = buildOrderCityAlertEmail({
      client: 'Topo Centras',
      agency: 'Open',
      invoiceId: '5506',
      from: '2026-09-21',
      to: '2026-10-04',
      approved: false,
      match: {
        rule: 'no-vilnius',
        vilnius: 0,
        kaunas: 3,
        klaipeda: 2,
        siauliai: 1,
        counts: cities(['Kaunas', 3], ['Klaipėda', 2], ['Šiauliai', 1]),
      },
    });
    expect(email.subject).toBe(
      'Vilniaus nėra, yra Kaunas, Klaipėda ir Šiauliai: Topo Centras | 5506'
    );
    expect(email.text).toContain('Agentūra: Open');
    expect(email.text).toContain('Patvirtintas: ne');
    expect(email.html).toContain('Topo Centras');
  });
});
