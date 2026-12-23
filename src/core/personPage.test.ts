import { describe, expect, it } from "vitest";
import { formatAirDate } from "./episodeLabel";
import { countFilmography, filmographyControls, personFacts } from "./personPage";

const TODAY = new Date(2026, 11, 23);

describe("the facts under a person's name (#457)", () => {
  it("writes the birth date out, with the age and birthplace", () => {
    expect(personFacts({ birthDate: "1980-01-01", birthplace: " Oslo, Norway " }, TODAY))
      .toEqual([`Born ${formatAirDate(new Date(1980, 0, 1))}`, "46 years old", "Oslo, Norway"]);
  });

  it("counts a birthday only once it has come", () => {
    expect(personFacts({ birthDate: "1980-12-23" }, TODAY)[1]).toBe("46 years old");
    expect(personFacts({ birthDate: "1980-12-24" }, TODAY)[1]).toBe("45 years old");
  });

  it("gives the age at death", () => {
    expect(personFacts({ birthDate: "1930-05-31", deathDate: "2020-05-30" }, TODAY))
      .toEqual([`Born ${formatAirDate(new Date(1930, 4, 31))}`, `Died ${formatAirDate(new Date(2020, 4, 30))} (age 89)`]);
    expect(personFacts({ deathDate: "2020-05-30" }, TODAY)).toEqual([`Died ${formatAirDate(new Date(2020, 4, 30))}`]);
  });

  it("keeps a date it can't read as sent, without an age, and shows nothing for no dates", () => {
    expect(personFacts({ birthDate: "1980" }, TODAY)).toEqual(["Born 1980"]);
    expect(personFacts({ birthDate: "2030-01-01" }, TODAY)).toHaveLength(1);
    expect(personFacts({}, TODAY)).toEqual([]);
  });
});

describe("the filmography's controls (#457)", () => {
  it("counts a list that came whole", () => {
    expect(countFilmography([{ Type: "Movie" }, { Type: "Series" }, { Type: "Movie" }, { Type: "AudioBook" }])).toEqual({ all: 4, movie: 2, series: 1 });
  });

  it("shows nothing for one row of titles, or before the counts are known", () => {
    expect(filmographyControls(undefined)).toEqual({ sort: false, types: [] });
    expect(filmographyControls({ all: 6, movie: 3, series: 3 })).toEqual({ sort: false, types: [] });
  });

  it("offers a split only when it would leave something out", () => {
    expect(filmographyControls({ all: 9, movie: 9, series: 0 })).toEqual({ sort: true, types: [] });
    expect(filmographyControls({ all: 9, movie: 5, series: 4 })).toEqual({ sort: true, types: ["movie", "series"] });
    expect(filmographyControls({ all: 9, movie: 8, series: 0 })).toEqual({ sort: true, types: ["movie"] });
  });
});
