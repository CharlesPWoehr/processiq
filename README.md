# ProcessIQ
### Industrial process simulation & optimization workspace

[**Launch ProcessIQ**](https://charlespwoehr.github.io/processiq/) · [Source code](https://github.com/CharlesPWoehr/processiq)

ProcessIQ is a desktop-first, browser-based chemical engineering prototype that connects process flowsheets to real steady-state calculations. Build equipment networks, calculate stream properties and utility demand, optimize operating conditions, and compare engineering tradeoffs. No server, paid API, or account is required.

> **Scope:** This is preliminary engineering and educational software. It is not a certified process simulator, process-safety analysis, equipment sizing guarantee, or real-equipment control system.

## Features

- Drag-and-drop flowsheet workspace with engineering symbols, directional streams, zoom/pan, undo, and contextual properties.
- Twelve equipment/stream categories: feed, product, mixer, splitter, pump, pipe, heater/cooler, countercurrent heat exchanger, isothermal CSTR, recovery separator, recycle and purge.
- Material and sensible-energy balances, component mass/molar flows, temperature, absolute pressure, density, heat capacity and sensible enthalpy.
- Topological solve order, damped iterative recycle convergence, validation and balance residuals.
- Bounded numerical optimization across multiple supported variables; rejects nonconverged or infeasible models. Objectives include production, yield, contribution margin, costs, utilities, waste and utility-related emissions.
- Sensitivity curves with infeasibility markers, economic and emissions assumptions, CSV exports, JSON import/export, local saving and printable simulation summary.
- Three built-in demonstration processes: continuous chemical manufacturing, pumping and piping, industrial heat recovery.

## Quick start

1. Open the live demo or download and double-click `index.html` (bundled and offline-capable). The **How to use** guide is available in the site header.
2. Start with **Build**, where the continuous manufacturing example loads automatically. Select equipment or a stream to inspect its properties. Click **Run simulation** to view the four key performance indicators.
3. Choose **Optimize**. Select the objective and variables, then run the preconfigured bounded search. Compare original and optimized performance, and apply or restore the conditions. Bounds, constraints and convergence are available under expandable details.
4. Use **Advanced analysis** within Simulate or Optimize to sweep a variable. Expand model settings for component properties, utility costs and emissions factors. Detailed stream calculations, engineering balances and cost breakdowns remain available under Simulate.
5. Use the compact **Project** menu to save, import/export, reset or access engineering documentation. Sensitivity results can be exported from the expanded analysis.

## Models and engineering basis

| Equipment | Governing calculation |
|---|---|
| Feed / stream | Component mass flow, molar flow = mass / MW; additive component liquid volumes; mass-weighted Cp |
| Mixer | Component material and sensible-energy closure; lowest nonzero inlet pressure |
| Splitter | Two outlets with identical composition; user-specified main branch fraction |
| Pump | Hydraulic power = volumetric flow × pressure rise; shaft power = hydraulic power / efficiency; head = ΔP/(ρg) |
| Pipe | Darcy–Weisbach + specified minor losses and elevation; laminar f = 64/Re; Swamee–Jain turbulent factor with interpolation in transition |
| Heater / cooler | Imposed outlet temperature; external sensible duty = ΣmᵢCpᵢΔT |
| Heat exchanger | Countercurrent effectiveness–NTU model, user-specified UA; equal-capacity limit ε = NTU/(1+NTU); no external heat loss |
| CSTR | Isothermal steady-state, parallel first-order reactions sharing one designated reactant; Arrhenius reference-rate formulation; X = Σkτ/(1+Σkτ); reaction extent and mass-balanced stoichiometry |
| Separator | Component-specific recovery to product branch; remainder to reject branch |
| Recycle / purge | Recycle tear edge, damped substitution, relative residual; purge outlets report disposal mass and cost |

### Units and calculation boundaries
Mass flow is kg/h, molar flow kmol/h, temperature °C (absolute Kelvin in Arrhenius), absolute pressure kPa, molecular weight kg/kmol, and Cp kJ/(kg·K). Rates are converted to kW where appropriate; sensible enthalpy uses 25 °C as reference. Reaction enthalpy is specified in kJ/mol at the reference state. Pump mechanical work is modeled separately from sensible thermal enthalpy (no predicted pump heating). Heat and cooling magnitudes are counted separately, not treated as primary energy. All component properties, utility prices, and emission factors are editable illustrations.

### Solver and optimization
The directed graph is validated for unique ports, connected paths from feed to outlet, and feedback cycles. Explicit recycle outlet edges act as tear streams; a topological sort computes all other equipment. Fixed-point updates damp component and sensible-enthalpy changes until relative tear-stream residual meets the configured tolerance or the iteration limit is reached. The solver reports both local and overall balances; failed solves are never accepted as valid.

Optimization samples a bounded grid and refines around the best feasible candidate using coordinate search. The actual process calculation is run for every candidate. Up to four variables can be selected; constraints can include production, minimum purity, maximum temperature/pressure, minimum delivery pressure, utility, feed or stream capacity. The result is the best feasible candidate **found**, not a certified global optimum. Sensitivity uses repeated bounded simulations. Computation yields to the browser event loop during batches of evaluations.

## Example case study: continuous manufacturing

Illustrative liquid-phase parallel reactions A → B and A → C, plus inert component I. Fresh feed goes through a mixer, preheater, isothermal stirred-tank reactor, separator, product outlet, and recycle/purge splitter. The model uses equal illustrative molar masses of 100 kg/kmol and specified recovery coefficients. Baseline fresh feed is 1,000 kg/h, reactor temperature 80 °C, 2 m³ volume, recycle fraction 0.72.

Optimize annual contribution subject to target B mass purity ≥85% and production ≥350 kg/h. Bounds: reactor temperature 50–125 °C, feed 500–1,800 kg/h, recycle fraction 0.20–0.90. With the included prices and 8,000 annual hours, the actual numerical search evaluates 374 candidates, of which 222 are feasible.

| Metric | Baseline | Best feasible candidate |
|---|---:|---:|
| Reactor temperature | 80 °C | 99.02 °C |
| Fresh feed | 1,000 kg/h | 1,800 kg/h |
| Recycle fraction | 0.720 | 0.831 |
| Target B production | 564.49 kg/h | 979.47 kg/h |
| Product B mass purity | 90.71% | 85.07% |
| Net target molar yield | 70.56% | 68.02% |
| Overall conversion | 82.05% | 86.76% |
| Heating + cooling + electrical duty | 57.53 kW | 32.31 kW |
| Modeled annual contribution | $13.05M | $22.22M |
| Utility-related emissions | 51.63 t CO₂e/yr | 25.15 t CO₂e/yr |
| Waste mass | 377.71 kg/h | 648.70 kg/h |

The best candidate increases modeled contribution (~70.4%) and throughput, but sacrifices purity/yield and increases absolute waste generation. It increases fresh feed to the upper bound. This illustrates real optimization tradeoffs, not guaranteed savings. The scenario is hypothetical; prices, capacity and utility/emission factors are not validated industrial data. Contribution is revenue less material, utility and disposal costs, not net profit.

## Validation and automated tests

Requires Node.js 20+ (no external dependencies). Run:

```bash
npm test
npm run build
```

The 29-test suite checks independent engineering benchmarks and model behavior:
- Pump 0.01 m³/s, ΔP 200 kPa, 80% efficiency → **2.5 kW** shaft power.
- Laminar Darcy-equivalent pressure drop vs Hagen–Poiseuille.
- Countercurrent equal-capacity exchanger at NTU=1 → effectiveness 0.5 and heat balance closure.
- Isothermal first-order CSTR vs analytical X = kτ/(1+kτ), parallel reaction selectivity, Arrhenius rates, mass-balanced stoichiometry.
- Separation recoveries, component conservation, sensible energy closure and a simple analytical 50% recycle loop.
- All three example processes, invalid input handling, missing ports, nonconvergence, constraints, infeasible optimizer search and sensitivity response.

## Architecture

| File | Responsibility |
|---|---|
| `models.js` | Units, stream properties, governing equipment models |
| `solver.js` | Graph validation, topological order, recycle convergence and balances |
| `economics.js` | Economic and environmental metrics |
| `examples.js` | Built-in process configurations |
| `optimize.js` | Bounded search, constraint evaluation, sensitivity |
| `app.js` | Interactive flowsheet, forms, charts and exports |
| `template.html`, `style.css`, `build.mjs` | Standalone browser build |
| `engine.test.js` | Independent benchmark and regression tests |
| `index.html` | Generated self-contained application, served by GitHub Pages |

There are no external JavaScript or CSS dependencies. IBM Plex Sans and DM Mono are bundled as unmodified OFL-licensed fonts (license notices in `fonts.css`). Save files remain in the browser; no data is sent to a server.

## Limitations and next steps
Constant-property, single-phase liquid approximation. No flash/VLE, distillation, phase changes, compressibility, hazardous-substance database, process safety or dynamic controls. Heat transfer coefficients and separator selectivity are user assumptions. CSTR supports parallel first-order reactions consuming one common reactant; no reversible or coupled nonlinear kinetics. Pressure drops require positive absolute outlet pressure but do not model cavitation or pump curves. No detailed CAPEX or lifecycle assessment; optional simple capital payback is capital divided by modeled positive annual contribution, not incremental discounted cash flow. Equipment capacity is represented by aggregate stream and user constraints rather than detailed equipment ratings. A promising next step is validated property packages, equipment cost curves, more advanced kinetics and benchmark cases against established process simulators.

Project developed with AI-assisted implementation and reviewed through iterative user feedback. Use as a transparent educational prototype.
