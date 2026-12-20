import { DICTIONARIES, getLanguage, showName } from './index.ts';
import type { Dictionary } from './es.ts';

/**
 * The log of the match and the errors are written in Spanish by whoever runs the rules, which
 * online is the server, and everyone at the table gets the same text. They are translated here,
 * on the way to the screen, so that players in different languages can share a room. The raw
 * text is what the rest of the code looks at.
 *
 * Holes: `{n…}` a figure, `{name…}` navigators, left as they are, and `{x…}` words of the game.
 */
export const MESSAGES: readonly (readonly [es: string, en: string])[] = [
  // Log: opening
  ['Comienza la exploración (Ronda 1) · {x}. Elige un vértice para tu primera aldea.', 'The exploration begins (Round 1) · {x}. Choose a vertex for your first village.'],
  ['Fundó su aldea inicial (+1 PV).', 'Founded a starting village (+1 VP).'],
  ['Fundó su aldea inicial (+1 PV). Recibió {x}.', 'Founded a starting village (+1 VP). Received {x}.'],
  ['Trazó su ruta inicial. ¡Comienza la partida! Turno de {name}.', 'Laid their starting route. The match begins! {name}’s turn.'],
  ['Trazó ruta inicial. Inicia Ronda 2 de colocación con {name}.', 'Laid a starting route. Round 2 of placements begins with {name}.'],
  ['Trazó ruta inicial. Sigue {name}.', 'Laid a starting route. {name} is next.'],
  // Log: dice
  ['Tiró 7 ({n1} + {n2}). Deben descartar: {names}. Luego se mueve {x}.', 'Rolled a 7 ({n1} + {n2}). Must discard: {names}. Then {x} moves.'],
  ['Tiró 7 ({n1} + {n2}). Debe mover {x}.', 'Rolled a 7 ({n1} + {n2}). Must move {x}.'],
  ['Tiró {n} ({n1} + {n2}) en {x}. Se repartieron {n3} carta(s).', 'Rolled {n} ({n1} + {n2}) on {x}. Cards dealt: {n3}.'],
  ['Tiró {n} ({n1} + {n2}) en {x}. Se repartieron {n3} carta(s). Eligen recurso: {names}.', 'Rolled {n} ({n1} + {n2}) on {x}. Cards dealt: {n3}. Choosing a resource: {names}.'],
  ['Tiró {n} ({n1} + {n2}) ({x}).', 'Rolled {n} ({n1} + {n2}) ({x}).'],
  ['Tiró {n} ({n1} + {n2}) ({x}). Eligen recurso: {names}.', 'Rolled {n} ({n1} + {n2}) ({x}). Choosing a resource: {names}.'],
  ['Eligió 1 {x} en su Islote de Obsidiana.', 'Chose 1 {x} at their Obsidian Islet.'],
  ['Descartó {n} carta(s) por el 7.', 'Discarded {n} card(s) because of the 7.'],
  ['Descartó {n} carta(s). El corsario puede zarpar.', 'Discarded {n} card(s). The corsair can set sail.'],
  // Log: corsairs
  ['Movió el corsario a {x}.', 'Moved the corsair to {x}.'],
  ['Movió el Buque Corsario a otras aguas.', 'Moved the Corsair Ship to other waters.'],
  ['{name} no tenía cartas que robar.', '{name} had no cards to steal.'],
  ['El Vigía robó 1 {x} a {name}.', 'The Lookout stole 1 {x} from {name}.'],
  ['Robó 1 carta aleatoria a {name}.', 'Stole 1 random card from {name}.'],
  // Log: building
  ['Trazó una Ruta Marítima gratuita.', 'Laid a free Sea Route.'],
  ['Trazó su primera Ruta Marítima con habilidad de La Cartógrafa (-1).', 'Laid their first Sea Route with The Cartographer’s ability (-1).'],
  ['Trazó una Ruta Marítima.', 'Laid a Sea Route.'],
  ['Botó un Navío gratuito.', 'Launched a free Ship.'],
  ['Botó un Navío.', 'Launched a Ship.'],
  ['Fundó una Aldea (+1 PV).', 'Founded a Village (+1 VP).'],
  ['Fundó una Aldea de contrabando desde su {x}, sin ruta que llegue (+1 PV).', 'Founded a smuggled Village from their {x}, with no route reaching it (+1 VP).'],
  ['Erigió {x} con habilidad de El Forjador (-1 Obsidiana, +1 PV).', 'Raised {x} with The Forger’s ability (-1 Obsidian, +1 VP).'],
  ['Amplió una Aldea a {x} (+1 PV).', 'Upgraded a Village to {x} (+1 VP).'],
  ['Descubrió {x} entre la niebla.', 'Found {x} in the fog.'],
  ['Descubrió {x1} entre la niebla. Recibió {x2}.', 'Found {x1} in the fog. Received {x2}.'],
  // Log: maneuvers
  ['Adquirió una Carta de Maniobra.', 'Bought a Maneuver Card.'],
  ['Jugó Vigía. Debe mover {x}.', 'Played Lookout. Must move {x}.'],
  ['Jugó Construcción de Rutas ({n} ruta(s) gratis).', 'Played Route Building ({n} free route(s)).'],
  ['No tienes dónde trazar rutas gratis: guarda la carta para más adelante.', 'You have nowhere to lay free routes: keep the card for later.'],
  ['Jugó Abundancia: obtuvo {x}.', 'Played Plenty: got {x}.'],
  ['Jugó Monopolio sobre {x} (recibió {n}).', 'Played Monopoly on {x} (received {n}).'],
  ['Jugó Marea Viva: {n} Ficha(s) de Marea por sus aldeas y ciudadelas en la costa.', 'Played Spring Tide: {n} Tide Token(s) for their villages and citadels on the coast.'],
  ['Jugó Filón de Obsidiana en el volcán del {n1}: obtuvo {n2} {x}.', 'Played Obsidian Vein on the volcano of {n1}: got {n2} {x}.'],
  ['No tienes aldeas ni ciudadelas en la costa: guarda la carta para más adelante.', 'You have no village or citadel on the coast: keep the card for later.'],
  ['No tienes ningún volcán que pueda producir: guarda la carta para más adelante.', 'None of your volcanoes can produce: keep the card for later.'],
  ['Elige un volcán con una aldea o ciudadela tuya que no bloquee el corsario.', 'Choose a volcano with one of your villages or citadels that the corsair does not block.'],
  // Log: trade
  ['Intercambió {n1} {x1} por 1 {x2} ({n2}:1).', 'Traded {n1} {x1} for 1 {x2} ({n2}:1).'],
  ['Canjeó {n} Fichas de Marea por 1 {x}.', 'Redeemed {n} Tide Tokens for 1 {x}.'],
  ['Cedió {x} a {name}.', 'Gave {x} to {name}.'],
  ['Propuso intercambio a un rival: ofrece {x1} por {x2}.', 'Proposed a trade to a rival: offers {x1} for {x2}.'],
  ['Propuso intercambio a todos los rivales: ofrece {x1} por {x2}.', 'Proposed a trade to all rivals: offers {x1} for {x2}.'],
  ['Propuso intercambio a {name}: ofrece {x1} por {x2}.', 'Proposed a trade to {name}: offers {x1} for {x2}.'],
  ['Aceptó el intercambio con {name} ({x1} ↔ {x2}).', 'Accepted the trade with {name} ({x1} ↔ {x2}).'],
  ['Está dispuesto a cerrar el intercambio.', 'Is willing to close the trade.'],
  ['Retiró su oferta de intercambio.', 'Withdrew their trade offer.'],
  ['Rechazó el intercambio (oferta cerrada).', 'Declined the trade (offer closed).'],
  ['Rechazó la oferta de intercambio.', 'Declined the trade offer.'],
  ['Contraofertó a {name}: ofrece {x1} por {x2}.', 'Made a counteroffer to {name}: offers {x1} for {x2}.'],
  // Log: titles, turns and the end
  ['Reclama la Ruta Comercial Más Larga ({n1} tramos, +{n2} PV).', 'Claims the Longest Trade Route ({n1} segments, +{n2} VP).'],
  ['Pierde la Ruta Comercial Más Larga (-{n} PV).', 'Loses the Longest Trade Route (-{n} VP).'],
  ['Obtiene el título de Gran Vigía ({n1} Vigías, +{n2} PV).', 'Earns the title of Grand Lookout ({n1} Lookouts, +{n2} VP).'],
  ['Terminó su turno. Turno de {name}.', 'Ended their turn. {name}’s turn.'],
  ['Terminó su turno. Construcción Especial de {name}.', 'Ended their turn. {name}’s Special Build.'],
  ['Dejó las herramientas. Turno de {name}.', 'Put down the tools. {name}’s turn.'],
  ['Dejó las herramientas. Construcción Especial de {name}.', 'Put down the tools. {name}’s Special Build.'],
  ['Cambia la marea: {x1}. {x2}', 'The tide turns: {x1}. {x2}'],
  ['¡El {x} suma {n} PV y gana la partida!', '{x} reaches {n} VP and wins the match!'],
  ['¡{name} alcanza {n} PV y gana la partida!', '{name} reaches {n} VP and wins the match!'],
  ['No queda sitio en la isla: {name} gana la partida con {n} PV.', 'There is no room left on the isle: {name} wins the match with {n} VP.'],
  // Captains' abilities
  ['Ruta con descuento (-1 recurso)', 'Discounted route (-1 resource)'],
  ['Ciudadela con -1 Obsidiana', 'Citadel for 1 Obsidian less'],
  ['Carta jugada al momento de comprarla', 'Card played as soon as it was bought'],
  ['Cambio {n}:1 del Mercader', 'The Merchant’s {n}:1 trade'],
  ['Cambio {n}:1 en sus puertos', '{n}:1 trade at their docks'],
  ['{name1} ha reclamado la plaza de {name2}.', '{name1} took over the seat of {name2}.'],
  ['Robo dirigido: 1 {x}', 'Targeted robbery: 1 {x}'],
  // Errors of the rules
  ['«Alianzas» requiere 4 o 6 navegantes.', '“Alliances” needs 4 or 6 navigators.'],
  ['En «Alianzas» los dos equipos deben tener el mismo número de navegantes.', 'In “Alliances” both teams must have the same number of navigators.'],
  ['La partida requiere entre 2 y {n} jugadores.', 'The match needs between 2 and {n} players.'],
  ['Solo se puede colocar una aldea inicial durante la fase de preparación.', 'A starting village can only be placed during setup.'],
  ['Ahora debes trazar una ruta adyacente a tu aldea.', 'Now you must lay a route next to your village.'],
  ['Vértice inválido: debe estar libre y respetar la distancia mínima.', 'Invalid vertex: it must be free and keep the minimum distance.'],
  ['A las islas exteriores solo se llega en navío: funda en una isla principal.', 'The outer isles can only be reached by ship: found on a main isle.'],
  ['Solo se puede colocar una ruta inicial durante la fase de preparación.', 'A starting route can only be placed during setup.'],
  ['Primero debes fundar una aldea.', 'First you must found a village.'],
  ['La arista debe estar libre y ser adyacente a la aldea recién fundada.', 'The edge must be free and next to the village you have just founded.'],
  ['Solo puedes tirar los dados en la fase ROLL_DICE.', 'You can only roll the dice at the start of your turn.'],
  ['Ahora no hay ningún Islote de Obsidiana que cobrar.', 'There is no Obsidian Islet to collect from right now.'],
  ['No tienes ningún recurso por elegir.', 'You have no resource to choose.'],
  ['Recurso no válido.', 'Invalid resource.'],
  ['Solo se descarta tras sacar un 7.', 'Cards are only discarded after a 7.'],
  ['No tienes ningún descarte pendiente.', 'You have nothing to discard.'],
  ['Cantidad de descarte inválida.', 'Invalid discard amount.'],
  ['Debes descartar exactamente {n} carta(s).', 'You must discard exactly {n} card(s).'],
  ['Jugador no encontrado.', 'Player not found.'],
  ['No tienes esas cartas para descartar.', 'You do not have those cards to discard.'],
  ['Víctima inválida para el robo.', 'Invalid target for the robbery.'],
  ['Solo El Vigía puede elegir un recurso específico al robar.', 'Only The Lookout can choose which resource to steal.'],
  ['{name} no tiene {x}.', '{name} has no {x}.'],
  ['El Vigía debe elegir qué recurso específico robar.', 'The Lookout must choose which resource to steal.'],
  ['El corsario solo puede moverse en la fase MOVE_ROBBER.', 'The corsair cannot be moved now.'],
  ['Esperando a que los jugadores con más de 7 cartas descarten.', 'Waiting for players with more than 7 cards to discard.'],
  ['Primero elige a qué rival robar.', 'First choose which rival to rob.'],
  ['Debes mover el corsario a un hexágono distinto al actual.', 'You must move the corsair to a different tile.'],
  ['Hexágono destino no encontrado.', 'Target tile not found.'],
  ['El corsario no puede adentrarse en la niebla.', 'The corsair cannot go into the fog.'],
  ['El corsario terrestre no navega: por el agua se mueve el Buque Corsario.', 'The land corsair does not sail: the Corsair Ship is the one that moves on water.'],
  ['Una Fortaleza Costera protege esa loseta del corsario.', 'A Coastal Fortress protects that tile from the corsair.'],
  ['El Buque Corsario solo navega en «Rutas y Corsarios».', 'The Corsair Ship only sails in “Routes & Corsairs”.'],
  ['Debes mover el Buque Corsario a otras aguas.', 'You must move the Corsair Ship to other waters.'],
  ['El Buque Corsario solo puede moverse por el agua.', 'The Corsair Ship can only move on water.'],
  ['Una Fortaleza Costera protege esas aguas del Buque Corsario.', 'A Coastal Fortress protects those waters from the Corsair Ship.'],
  ['El rival elegido no tiene cartas ni piezas en esa loseta.', 'The chosen rival has no cards or no pieces on that tile.'],
  ['No hay ningún robo pendiente en este momento.', 'There is no pending robbery right now.'],
  ['El jugador seleccionado no es un objetivo válido para el robo.', 'That player is not a valid target for the robbery.'],
  ['Ahora no puedes construir rutas.', 'You cannot lay routes now.'],
  ['Ya usaste tus {n} rutas.', 'You have already used your {n} routes.'],
  ['Recursos insuficientes para trazar tu ruta con descuento.', 'Not enough resources for your discounted route.'],
  ['Recursos insuficientes para trazar una ruta marítima.', 'Not enough resources to lay a sea route.'],
  ['La ruta debe estar libre y conectada a tu red.', 'The route must be free and connected to your network.'],
  ['Los navíos solo navegan en «Rutas y Corsarios».', 'Ships only sail in “Routes & Corsairs”.'],
  ['Ahora no puedes botar navíos.', 'You cannot launch ships now.'],
  ['Ya usaste tus {n} navíos.', 'You have already used your {n} ships.'],
  ['Recursos insuficientes para botar un navío.', 'Not enough resources to launch a ship.'],
  ['El Buque Corsario bloquea esas aguas.', 'The Corsair Ship blocks those waters.'],
  ['El navío debe ir en agua libre, junto a una aldea, una ciudadela u otro navío tuyos.', 'The ship must go on free water, next to a village, a citadel or another ship of yours.'],
  ['Ahora no puedes fundar aldeas.', 'You cannot found villages now.'],
  ['Recursos insuficientes para fundar una aldea.', 'Not enough resources to found a village.'],
  ['Ya tienes {n} aldeas en el tablero; amplía una a Ciudadela.', 'You already have {n} villages on the board; upgrade one to a Citadel.'],
  ['El vértice debe estar libre y respetar la distancia mínima.', 'The vertex must be free and keep the minimum distance.'],
  ['La aldea debe conectarse a una de tus rutas.', 'The village must connect to one of your routes.'],
  ['Ahora no puedes ampliar a ciudadela.', 'You cannot upgrade to a citadel now.'],
  ['En «Travesía Clásica» las ciudadelas no se especializan.', 'In “Classic Voyage” citadels do not specialise.'],
  ['Elige entre Lonja Mercante, Fortaleza Costera, Astillero y Guarida de Contrabandistas.', 'Choose between Merchant Guild, Coastal Fortress, Shipyard and Smugglers’ Den.'],
  ['Recursos insuficientes para erigir una ciudadela.', 'Not enough resources to raise a citadel.'],
  ['Ya erigiste tus {n} ciudadelas.', 'You have already raised your {n} citadels.'],
  ['Solo puedes ampliar una de tus propias aldeas.', 'You can only upgrade one of your own villages.'],
  ['Ahora no puedes comprar cartas de maniobra.', 'You cannot buy maneuver cards now.'],
  ['No quedan cartas en el mazo de maniobras.', 'There are no cards left in the maneuver deck.'],
  ['Recursos insuficientes para comprar una Carta de Maniobra.', 'Not enough resources to buy a Maneuver Card.'],
  ['No puedes jugar cartas de maniobra en esta fase.', 'You cannot play maneuver cards now.'],
  ['Solo puedes jugar una Carta de Maniobra por turno.', 'You can only play one Maneuver Card per turn.'],
  ['Carta de maniobra no encontrada en tu mano.', 'That maneuver card is not in your hand.'],
  ['Esta carta de maniobra ya fue jugada.', 'That maneuver card has already been played.'],
  ['Las cartas de Punto de Victoria permanecen ocultas y suman automáticamente.', 'Victory Point cards stay hidden and count on their own.'],
  ['No puedes jugar una carta de maniobra en el mismo turno en que la compras.', 'You cannot play a maneuver card on the same turn you buy it.'],
  ['Antes de tirar los dados solo puedes jugar una carta de Vigía.', 'Before rolling the dice you can only play a Lookout card.'],
  ['Debes elegir 2 recursos para Abundancia.', 'You must choose 2 resources for Plenty.'],
  ['Debes elegir 1 recurso para Monopolio.', 'You must choose 1 resource for Monopoly.'],
  ['Solo puedes comerciar con la banca en MAIN_ACTION.', 'You cannot trade with the bank now.'],
  ['Debes elegir un recurso distinto para recibir.', 'You must choose a different resource to receive.'],
  ['Necesitas {n1} de {x} para el cambio {n2}:1.', 'You need {n1} {x} for the {n2}:1 trade.'],
  ['Solo puedes canjear Fichas de Marea en MAIN_ACTION.', 'You cannot redeem Tide Tokens now.'],
  ['Necesitas {n} Fichas de Marea para canjear un recurso.', 'You need {n} Tide Tokens to redeem a resource.'],
  ['Elige al menos 1 carta que ceder o pedir.', 'Choose at least 1 card to give or ask for.'],
  ['Debes ofrecer al menos 1 recurso.', 'You must offer at least 1 resource.'],
  ['Debes pedir al menos 1 recurso.', 'You must ask for at least 1 resource.'],
  ['Cantidad de intercambio inválida.', 'Invalid trade amount.'],
  ['No puedes ofrecer y pedir el mismo recurso simultáneamente.', 'You cannot offer and ask for the same resource.'],
  ['Solo puedes proponer intercambios entre jugadores en MAIN_ACTION.', 'You cannot propose trades to other players now.'],
  ['Ya hay una oferta de intercambio activa.', 'There is already an open trade offer.'],
  ['Solo el jugador en turno puede iniciar una oferta de intercambio.', 'Only the player whose turn it is can start a trade offer.'],
  ['Jugador destinatario inválido.', 'Invalid recipient.'],
  ['No tienes suficientes cartas para ofrecer ese intercambio.', 'You do not have enough cards to offer that trade.'],
  ['No hay ninguna oferta de intercambio activa para aceptar.', 'There is no open trade offer to accept.'],
  ['No puedes aceptar tu propia oferta.', 'You cannot accept your own offer.'],
  ['Esta oferta está dirigida a otro jugador.', 'This offer is for another player.'],
  ['Ya habías rechazado esta oferta.', 'You had already declined this offer.'],
  ['Jugador de intercambio no encontrado.', 'Trading player not found.'],
  ['{name} ya no dispone de los recursos ofrecidos.', '{name} no longer has the resources on offer.'],
  ['{name} no dispone de los recursos solicitados.', '{name} does not have the resources asked for.'],
  ['No hay ninguna oferta de intercambio activa.', 'There is no open trade offer.'],
  ['Solo quien propuso la oferta puede cerrar el trato.', 'Only whoever made the offer can close the deal.'],
  ['Ese jugador no ha aceptado la oferta.', 'That player has not accepted the offer.'],
  ['Esta oferta no estaba dirigida a ti.', 'This offer was not for you.'],
  ['No hay ninguna oferta activa para contraofertar.', 'There is no open offer to counter.'],
  ['No puedes contraofertar tu propia oferta.', 'You cannot counter your own offer.'],
  ['Solo el destinatario puede contraofertar esta oferta.', 'Only its recipient can counter this offer.'],
  ['Ya hay quien acepta esta oferta: acéptala o recházala.', 'Someone already accepts this offer: accept it or decline it.'],
  ['No tienes suficientes cartas para esa contraoferta.', 'You do not have enough cards for that counteroffer.'],
  ['Solo puedes terminar el turno durante MAIN_ACTION.', 'You cannot end your turn now.'],
  // Errors of the rooms
  ['No fue posible generar un código de sala disponible.', 'No room code was available.'],
  ['No existe ninguna sala con el código {name}.', 'There is no room with the code {name}.'],
  ['La partida ya comenzó. Necesitas tu token de sesión para reconectarte.', 'The match has already begun. You can only come back from the device you joined with.'],
  ['La partida ya comenzó y no hay ninguna plaza libre para volver.', 'The match has already begun and there is no free seat to come back to.'],
  ['La partida ya comenzó: elige tu plaza para volver a ella.', 'The match has already begun: choose your seat to go back to it.'],
  ['Esa plaza no se puede reclamar: solo las de navegantes desconectados.', 'That seat cannot be claimed: only those of disconnected navigators.'],
  ['La sala ya está completa.', 'The room is already full.'],
  ['Sala no encontrada.', 'Room not found.'],
  ['No puedes cambiar de Capitán con la partida iniciada.', 'You cannot change Captain once the match has begun.'],
  ['Capitán no válido.', 'Invalid Captain.'],
  ['Jugador no encontrado en la sala.', 'Player not found in the room.'],
  ['No puedes cambiar de equipo con la partida iniciada.', 'You cannot change teams once the match has begun.'],
  ['Esta sala no juega en «Alianzas».', 'This room is not playing “Alliances”.'],
  ['Equipo no válido.', 'Invalid team.'],
  ['Solo el anfitrión puede cambiar de equipo a los demás.', 'Only the host can move others to another team.'],
  ['Solo el anfitrión puede cambiar las opciones de la partida.', 'Only the host can change the match options.'],
  ['No puedes cambiar las opciones con la partida iniciada.', 'You cannot change the options once the match has begun.'],
  ['La partida ya ha comenzado.', 'The match has already begun.'],
  ['Solo el anfitrión puede cambiar la tripulación.', 'Only the host can change the crew.'],
  ['No puedes cambiar la tripulación con la partida iniciada.', 'You cannot change the crew once the match has begun.'],
  ['Nivel de IA no válido.', 'Invalid AI level.'],
  ['Ese puesto no se puede liberar.', 'That seat cannot be freed.'],
  ['Solo puedes retirar a la IA o a quien haya perdido la conexión.', 'You can only remove the AI or someone who has lost their connection.'],
  ['Solo el anfitrión puede iniciar la partida.', 'Only the host can start the match.'],
  ['Se necesitan al menos 2 participantes para empezar.', 'At least 2 players are needed to start.'],
  ['Todavía hay navegantes sin confirmar que están listos.', 'Some navigators are not ready yet.'],
  ['En «Alianzas» hacen falta {n} navegantes: cubre los puestos libres con la IA.', '“Alliances” needs {n} navigators: fill the free seats with the AI.'],
  ['Los dos equipos deben tener el mismo número de navegantes.', 'Both teams must have the same number of navigators.'],
  ['La partida aún no ha comenzado.', 'The match has not begun yet.'],
  ['La partida ya ha terminado.', 'The match is already over.'],
  ['No es tu turno (turno de {name}).', 'It is not your turn (it is {name}’s).'],
  ['Esa oferta ya no está disponible.', 'That offer is no longer available.'],
  ['Acción de juego no reconocida.', 'Unknown game action.'],
  ['Reacción no válida.', 'Invalid reaction.'],
  ['Espera un momento antes de enviar otra reacción.', 'Wait a moment before sending another message.'],
  ['No perteneces a ninguna sala.', 'You are not in any room.'],
  ['Sesión no vinculada a ninguna sala.', 'This session is not linked to any room.'],
  ['Error al crear la sala.', 'The room could not be created.'],
  ['Error al elegir Capitán.', 'The Captain could not be chosen.'],
  ['Error al elegir equipo.', 'The team could not be chosen.'],
  ['Error al cambiar las opciones.', 'The options could not be changed.'],
  ['Error al confirmar.', 'Your confirmation failed.'],
  ['Error al añadir la IA.', 'The AI could not be added.'],
  ['Error al liberar el puesto.', 'The seat could not be freed.'],
  ['Error al unirse a la sala.', 'The room could not be joined.'],
  ['Error al iniciar partida.', 'The match could not be started.'],
  ['Acción rechazada por el servidor.', 'The server rejected the action.'],
  ['Error al enviar la reacción.', 'The message could not be sent.'],
  // Errors of the connection
  ['La sala {name} ya no está activa.', 'Room {name} is no longer active.'],
  ['Conexión cancelada.', 'Connection cancelled.'],
  ['Servidor online no configurado.', 'Online server not configured.'],
  ['No se pudo conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.', 'Could not connect to the server. Check your connection and try again.'],
  ['No se pudo conectar. Comprueba tu conexión a internet.', 'Could not connect. Check your internet connection.'],
  ['El servidor no responde. Inténtalo de nuevo.', 'The server is not responding. Try again.'],
  ['Has abierto esta partida en otra pestaña o dispositivo. Para seguir aquí, pulsa «Volver a la partida».', 'You opened this match in another tab or device. To keep playing here, press “Back to match”.'],
  ['No se pudo entrar en la sala.', 'The room could not be joined.'],
  ['No se pudo cambiar de Capitán.', 'The Captain could not be changed.'],
  ['No se pudo cambiar de equipo.', 'The team could not be changed.'],
  ['No se pudieron cambiar las opciones.', 'The options could not be changed.'],
  ['No se pudo confirmar.', 'Your confirmation failed.'],
  ['No se pudo añadir la IA.', 'The AI could not be added.'],
  ['No se pudo liberar el puesto.', 'The seat could not be freed.'],
  ['No se pudo iniciar la partida.', 'The match could not be started.'],
  ['Sin conexión con el servidor. Intentando reconectar...', 'No connection to the server. Trying to reconnect...'],
  // Errors of the Navigator Code
  ['El código está incompleto o mal copiado. Cópialo entero, desde «KHAROS» hasta el final.', 'The code is incomplete or was copied badly. Copy all of it, from “KHAROS” to the end.'],
  ['Eso no es un Código de Navegante: empieza por «KHAROS1-».', 'That is not a Navigator Code: they start with “KHAROS1-”.'],
  ['Este código es de otra versión del juego. Actualízalo en los dos dispositivos.', 'This code is from another version of the game. Update it on both devices.'],
];

/* ------------------------------- Words of the game ------------------------------ */

function addTerms(terms: Map<string, string>, from: unknown, to: unknown): void {
  if (typeof from === 'string' && typeof to === 'string') terms.set(from, to);
  else if (from && to && typeof from === 'object' && typeof to === 'object') {
    for (const key of Object.keys(from)) {
      addTerms(terms, (from as Record<string, unknown>)[key], (to as Record<string, unknown>)[key]);
    }
  }
}

function buildTerms({ es, en }: { readonly es: Dictionary; readonly en: Dictionary }): ReadonlyMap<string, string> {
  const terms = new Map<string, string>([
    ['Islote de Obsidiana', 'Obsidian Islet'],
    ['aguas abiertas', 'open waters'],
    ['sin producción', 'no production'],
    ['nada', 'nothing'],
    ['el corsario', 'the corsair'],
    ['el corsario o el Buque Corsario', 'the corsair or the Corsair Ship'],
    ['Ciudadela', 'Citadel'],
  ]);
  for (const table of ['captains', 'enclaves', 'tides', 'teams', 'terrains', 'resources'] as const) {
    addTerms(terms, es[table], en[table]);
  }
  return terms;
}

const TERMS = buildTerms(DICTIONARIES);

/** A word, or several: «Selva (6) y Volcán», «2 Teca + 1 Especias». null if one is unknown. */
function translateWords(text: string): string | null {
  const whole = TERMS.get(text);
  if (whole !== undefined) return whole;
  let isKnown = true;
  const words = text.split(/( \+ |, | y )/).map((word, index) => {
    if (index % 2 === 1) return word === ' y ' ? ' and ' : word;
    const [, amount, name, token] = /^(\d+ )?(.*?)( \(\d+\))?$/.exec(word)!;
    const term = TERMS.get(name);
    if (term === undefined) isKnown = false;
    return `${amount ?? ''}${term}${token ?? ''}`;
  });
  return isKnown ? words.join('') : null;
}

/* ----------------------------------- Matching ----------------------------------- */

const HOLE = /\{(\w+)\}/g;
const escapeText = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const SENTENCES: ReadonlyMap<string, string> = new Map(MESSAGES.filter(([from]) => !from.includes('{')));

const PATTERNS = MESSAGES.filter(([from]) => from.includes('{')).map(([from, to]) => {
  const source = from
    .split(HOLE)
    .map((part, index) => (index % 2 === 0 ? escapeText(part) : `(?<${part}>${part.startsWith('n') && !part.startsWith('name') ? '\\d+' : '.+?'})`))
    .join('');
  return { pattern: new RegExp(`^${source}$`), to };
});

const toEnglishName = (name: string) => name.replace(/ \(IA\)/g, ' (AI)');

/** The message in English, or null when nothing here covers it. */
export function translateMessage(message: string): string | null {
  const sentence = SENTENCES.get(message);
  if (sentence !== undefined) return sentence;
  for (const { pattern, to } of PATTERNS) {
    const holes = pattern.exec(message)?.groups;
    if (!holes) continue;
    let isKnown = true;
    const text = to.replace(HOLE, (_, hole: string) => {
      if (!hole.startsWith('x')) return hole.startsWith('name') ? toEnglishName(holes[hole]) : holes[hole];
      const words = translateWords(holes[hole]);
      if (words === null) isKnown = false;
      return words ?? '';
    });
    if (isKnown) return text;
  }
  return null;
}

const cache = new Map<string, string>();

/** A message of the match or of the server, in the language of the interface. */
export function localizeMessage(message: string): string {
  if (getLanguage() === 'es') return message;
  let text = cache.get(message);
  if (text === undefined) {
    // A newer server may send one this version does not know: better in Spanish than nothing
    text = translateMessage(message) ?? showName(message);
    if (cache.size > 500) cache.clear();
    cache.set(message, text);
  }
  return text;
}
