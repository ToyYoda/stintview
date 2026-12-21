/** How the crew works in this car/series: fuel rate, tyre time, fuel and tyres at once or not. */
export interface StopModel {
  /** Litres per second. */
  fillRate: number;
  /** Seconds for all four tyres. */
  tyreTime: number;
  simultaneous: boolean;
}

export interface StopRequest {
  /** Litres that will actually go in. */
  fuel: number;
  tyres: number;
  /** Mandatory repair seconds (0 with fast repair). */
  repair: number;
}

/**
 * Stationary time. Repairs run after the service (seen in the 06.06. race: the optional
 * repair clock only started once fuel and tyres were done).
 */
export function stationaryTime(req: StopRequest, m: StopModel) {
  const fuelTime = req.fuel > 0 ? req.fuel / m.fillRate : 0;
  const tyreTime = req.tyres > 0 ? (m.tyreTime * req.tyres) / 4 : 0;
  const service = m.simultaneous ? Math.max(fuelTime, tyreTime) : fuelTime + tyreTime;
  return { fuelTime, tyreTime, stationary: service + req.repair };
}
