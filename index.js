const {
    Client,
    GatewayIntentBits,
    Partials,
    EmbedBuilder,
    ButtonBuilder,
    ButtonStyle,
    ActionRowBuilder,
    PermissionsBitField
} = require("discord.js");
const fs = require("fs");
const ms = require("ms");
const config = require("./config.json");

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildInvites,
        GatewayIntentBits.GuildMessageReactions
    ],
    partials: [
        Partials.Message,
        Partials.Channel,
        Partials.GuildMember,
        Partials.Reaction,
        Partials.User
    ]
});

// ---------- DATA HELPERS ----------

function loadJSON(path, fallback) {
    if (!fs.existsSync(path)) return fallback;
    try {
        return JSON.parse(fs.readFileSync(path));
    } catch {
        return fallback;
    }
}

function saveJSON(path, data) {
    fs.writeFileSync(path, JSON.stringify(data, null, 2));
}

let giveaways = loadJSON("./giveaways.json", {});
let templates = loadJSON("./templates.json", {});
let inviteStats = loadJSON("./invites.json", {});   // { userId: { joins, leaves, fake, added } }
let messageStats = loadJSON("./messages.json", {}); // { userId: { today, week, month, total, spam } }
let levelStats = loadJSON("./levels.json", {});     // { userId: level }
let roleEntries = loadJSON("./roleEntries.json", {}); // { roleId: amount }
let reminders = loadJSON("./reminders.json", {});   // { id: { userId, channelId, text, time, repeatMs } }
let modUsage = loadJSON("./modUsage.json", {});     // { userId: { bans, kicks, locked } }
let afkData = loadJSON("./afk.json", {});           // { userId: { reason, since } }
let snipeData = {};                                 // { channelId: { content, authorTag, time } }

// invite cache
const guildInvites = new Map();

// spin rig
let riggedSpinName = null;

// reminder ID counter
let reminderCounter = 1;

// ---------- INIT ----------

client.once("ready", async () => {
    console.log(`Logged in as ${client.user.tag}`);

    const guild = client.guilds.cache.get(config.guildId);
    if (guild) {
        const invites = await guild.invites.fetch().catch(() => null);
        if (invites) guildInvites.set(guild.id, invites);
    }

    // Start reminder loop
    setInterval(checkReminders, 5000);

    // Start auto-end giveaways loop
    setInterval(checkGiveaways, 15000);
});

// ---------- INVITE TRACKING ----------

client.on("inviteCreate", async invite => {
    const guild = invite.guild;
    const invites = await guild.invites.fetch().catch(() => null);
    if (invites) guildInvites.set(guild.id, invites);
});

client.on("inviteDelete", async invite => {
    const guild = invite.guild;
    const invites = await guild.invites.fetch().catch(() => null);
    if (invites) guildInvites.set(guild.id, invites);
});

client.on("guildMemberAdd", async member => {
    const guild = member.guild;
    const cachedInvites = guildInvites.get(guild.id);
    const newInvites = await guild.invites.fetch().catch(() => null);
    if (!cachedInvites || !newInvites) return;

    const usedInvite = newInvites.find(i => {
        const cached = cachedInvites.get(i.code);
        return cached && i.uses > cached.uses;
    });

    guildInvites.set(guild.id, newInvites);

    if (!usedInvite || !usedInvite.inviter) return;

    const inviterId = usedInvite.inviter.id;
    if (!inviteStats[inviterId]) {
        inviteStats[inviterId] = { joins: 0, leaves: 0, fake: 0, added: 0 };
    }
    inviteStats[inviterId].joins++;
    saveJSON("./invites.json", inviteStats);
});

// ---------- MESSAGE TRACKING + AFK CLEAR ----------

client.on("messageCreate", msg => {
    if (!msg.guild || msg.author.bot) return;

    // AFK clear
    if (afkData[msg.author.id]) {
        delete afkData[msg.author.id];
        saveJSON("./afk.json", afkData);
        msg.reply("Welcome back, your AFK status has been removed.").catch(() => null);
    }

    // AFK pings
    for (const [id, data] of Object.entries(afkData)) {
        if (msg.mentions.users.has(id)) {
            msg.reply(
                `<@${id}> is AFK: **${data.reason || "No reason provided"}** (since <t:${Math.floor(
                    data.since / 1000
                )}:R>)`
            ).catch(() => null);
        }
    }

    const id = msg.author.id;
    if (!messageStats[id]) {
        messageStats[id] = { today: 0, week: 0, month: 0, total: 0, spam: 0 };
    }
    messageStats[id].today++;
    messageStats[id].week++;
    messageStats[id].month++;
    messageStats[id].total++;
    saveJSON("./messages.json", messageStats);

    // dban/dkick prefix commands
    handlePrefixCommands(msg);
});

// ---------- SNIPE (DELETED MESSAGES) ----------

client.on("messageDelete", msg => {
    if (!msg.guild || msg.author?.bot) return;
    snipeData[msg.channel.id] = {
        content: msg.content || "(no content)",
        authorTag: msg.author?.tag || "Unknown",
        time: Date.now()
    };
});

// ---------- HELPERS ----------

function findGiveaway(id) {
    return giveaways[id];
}

function hexOrDefault(str, fallback) {
    if (!str) return fallback;
    if (!/^#?[0-9A-Fa-f]{6}$/.test(str)) return fallback;
    return str.startsWith("#") ? str : `#${str}`;
}

function getUserLevel(id) {
    return levelStats[id]?.level || 0;
}

function getMessageCounts(id) {
    return messageStats[id] || { today: 0, week: 0, month: 0, total: 0, spam: 0 };
}

function getRoleBonusEntries(member) {
    let bonus = 0;
    for (const [roleId, amount] of Object.entries(roleEntries)) {
        if (member.roles.cache.has(roleId)) {
            bonus += amount;
        }
    }
    return bonus;
}

function generateOwnerCode() {
    return Math.floor(100000 + Math.random() * 900000).toString();
}

// ---------- REMINDER LOOP ----------

async function checkReminders() {
    const now = Date.now();
    for (const [id, r] of Object.entries(reminders)) {
        if (r.time <= now) {
            const channel = await client.channels.fetch(r.channelId).catch(() => null);
            if (channel && channel.isTextBased()) {
                const mention = r.userId ? `<@${r.userId}>` : "";
                const embed = new EmbedBuilder()
                    .setTitle("⏰ Reminder")
                    .setDescription(`${mention} ${r.text}`)
                    .setColor("#FEE75C")
                    .setTimestamp(new Date());

                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId(`reminder_snooze_10_${id}`)
                        .setLabel("Snooze 10m")
                        .setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder()
                        .setCustomId(`reminder_snooze_60_${id}`)
                        .setLabel("Snooze 1h")
                        .setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder()
                        .setCustomId(`reminder_done_${id}`)
                        .setLabel("Done")
                        .setStyle(ButtonStyle.Success)
                );

                await channel.send({ embeds: [embed], components: [row] }).catch(() => null);
            }

            if (r.repeatMs && r.repeatMs > 0) {
                reminders[id].time = now + r.repeatMs;
            } else {
                delete reminders[id];
            }
            saveJSON("./reminders.json", reminders);
        }
    }
}

// ---------- GIVEAWAY AUTO-END LOOP ----------

async function checkGiveaways() {
    const now = Date.now();
    for (const [id, gw] of Object.entries(giveaways)) {
        if (gw.endAt && gw.endAt <= now) {
            const guild = client.guilds.cache.get(config.guildId);
            if (!guild) continue;
            const channel = guild.channels.cache.get(gw.channelId);
            if (!channel || !channel.isTextBased()) continue;

            const entries = gw.entries || [];
            if (entries.length === 0) {
                const embed = new EmbedBuilder()
                    .setTitle("🎉 GIVEAWAY ENDED (No Winners) 🎉")
                    .setDescription(
                        `Prize: **${gw.prize}**\n` +
                        `No valid participants.\n` +
                        `Hosted by: <@${gw.hostId}>`
                    )
                    .setColor(gw.endColor || "#2b2d31");
                await channel.send({ embeds: [embed] }).catch(() => null);
                delete giveaways[id];
                saveJSON("./giveaways.json", giveaways);
                continue;
            }

            let winnerId;
            const weighted = [];
            for (const uid of entries) {
                const member = guild.members.cache.get(uid);
                if (!member) continue;
                const bonus = getRoleBonusEntries(member);
                const weight = 1 + bonus;
                for (let i = 0; i < weight; i++) weighted.push(uid);
            }
            if (weighted.length === 0) {
                const embed = new EmbedBuilder()
                    .setTitle("🎉 GIVEAWAY ENDED (No Winners) 🎉")
                    .setDescription(
                        `Prize: **${gw.prize}**\n` +
                        `No valid participants.\n` +
                        `Hosted by: <@${gw.hostId}>`
                    )
                    .setColor(gw.endColor || "#2b2d31");
                await channel.send({ embeds: [embed] }).catch(() => null);
                delete giveaways[id];
                saveJSON("./giveaways.json", giveaways);
                continue;
            }

            if (gw.preWinnerId && entries.includes(gw.preWinnerId)) {
                winnerId = gw.preWinnerId;
            } else {
                winnerId = weighted[Math.floor(Math.random() * weighted.length)];
            }

            const winner = `<@${winnerId}>`;

            const embed = new EmbedBuilder()
                .setTitle("🎉 GIVEAWAY ENDED 🎉")
                .setDescription(
                    `Prize: **${gw.prize}**\n` +
                    `Winner: ${winner}\n` +
                    `Hosted by: <@${gw.hostId}>`
                )
                .setColor(gw.endColor || "#2b2d31");

            await channel.send({ embeds: [embed] }).catch(() => null);

            if (gw.winnersRoleId) {
                const member = guild.members.cache.get(winnerId);
                const role = guild.roles.cache.get(gw.winnersRoleId);
                if (member && role) {
                    member.roles.add(role).catch(() => null);
                }
            }

            if (gw.winnersDM) {
                const user = await client.users.fetch(winnerId).catch(() => null);
                if (user) user.send(gw.winnersDM).catch(() => null);
            }

            delete giveaways[id];
            saveJSON("./giveaways.json", giveaways);
        }
    }
}

// ---------- PREFIX MODERATION (dban/dkick) ----------

async function handlePrefixCommands(msg) {
    const prefix = "!";
    if (!msg.content.startsWith(prefix)) return;

    const args = msg.content.slice(prefix.length).trim().split(/\s+/);
    const cmd = args.shift()?.toLowerCase();

    if (cmd !== "dban" && cmd !== "dkick") return;

    const member = msg.member;
    if (!member) return;

    // Only roles with BanMembers/KickMembers or Admin
    const perms = member.permissions;
    if (!perms.has(PermissionsBitField.Flags.BanMembers) &&
        !perms.has(PermissionsBitField.Flags.KickMembers) &&
        !perms.has(PermissionsBitField.Flags.Administrator)) {
        return msg.reply("You don't have permission to use this command.").catch(() => null);
    }

    if (!modUsage[member.id]) {
        modUsage[member.id] = { bans: 0, kicks: 0, locked: false };
    }

    if (modUsage[member.id].locked) {
        return msg.reply("You are locked from using dban/dkick. Ask the owner for the reset code.").catch(() => null);
    }

    const target = msg.mentions.members.first();
    if (!target) {
        return msg.reply("Mention a user to ban/kick.").catch(() => null);
    }

    const reason = args.join(" ") || "No reason provided";

    if (cmd === "dban") {
        await target.ban({ reason }).catch(() => null);
        modUsage[member.id].bans++;
    } else if (cmd === "dkick") {
        await target.kick(reason).catch(() => null);
        modUsage[member.id].kicks++;
    }

    if (modUsage[member.id].bans + modUsage[member.id].kicks >= 3) {
        modUsage[member.id].locked = true;
        const owner = await client.users.fetch(config.ownerId).catch(() => null);
        if (owner) {
            const code = generateOwnerCode();
            modUsage.ownerCode = code;
            owner.send(
                `Moderator **${member.user.tag}** reached 3 actions.\n` +
                `Reset code: **${code}**\n` +
                `Use: \`!modreset ${member.id} ${code}\` in any channel.`
            ).catch(() => null);
        }
    }

    saveJSON("./modUsage.json", modUsage);

    msg.reply(
        `${cmd === "dban" ? "Banned" : "Kicked"} **${target.user.tag}** for: ${reason}`
    ).catch(() => null);

    // Owner reset command
    if (cmd === "modreset") return;
}

client.on("messageCreate", async msg => {
    if (!msg.guild || msg.author.bot) return;
    const prefix = "!";
    if (!msg.content.startsWith(prefix)) return;

    const args = msg.content.slice(prefix.length).trim().split(/\s+/);
    const cmd = args.shift()?.toLowerCase();

    if (cmd === "modreset") {
        if (msg.author.id !== config.ownerId) {
            return msg.reply("Only the owner can use this command.").catch(() => null);
        }
        const targetId = args[0];
        const code = args[1];
        if (!targetId || !code) {
            return msg.reply("Usage: !modreset <userId> <code>").catch(() => null);
        }
        if (modUsage.ownerCode !== code) {
            return msg.reply("Invalid code.").catch(() => null);
        }
        if (!modUsage[targetId]) {
            return msg.reply("No data for that user.").catch(() => null);
        }
        modUsage[targetId].bans = 0;
        modUsage[targetId].kicks = 0;
        modUsage[targetId].locked = false;
        delete modUsage.ownerCode;
        saveJSON("./modUsage.json", modUsage);
        msg.reply(`Reset mod usage for <@${targetId}>.`).catch(() => null);
    }
});

// ---------- SLASH COMMANDS ----------

client.on("interactionCreate", async interaction => {
    if (interaction.isChatInputCommand()) {
        const { commandName, options } = interaction;

        // ===== GIVEAWAY =====
        if (commandName === "giveaway") {
            const sub = options.getSubcommand();

            // CREATE
            if (sub === "create") {
                const duration = options.getString("duration");
                const winners = options.getInteger("winners");
                const prize = options.getString("prize");
                const channel = options.getChannel("channel");
                const templateName = options.getString("use-template");
                const hostUser = options.getUser("host") || interaction.user;
                const createMsg = options.getString("giveaway-create-message");
                const winnersRole = options.getRole("giveaway-winners-role");
                const winnersDM = options.getString("giveaway-winners-dm-message");
                const image = options.getString("image");
                const thumbnail = options.getString("thumbnail");
                const requiredRole = options.getRole("required-role");
                const requiredLevel = options.getInteger("required-level");
                const reqDaily = options.getInteger("required-daily-messages");
                const reqWeekly = options.getInteger("required-weekly-messages");
                const reqMonthly = options.getInteger("required-monthly-messages");
                const reqTotal = options.getInteger("required-total-messages");
                const bypassRole = options.getRole("requirement-bypass-role");
                const color = hexOrDefault(options.getString("color"), "#5865F2");
                const endColor = hexOrDefault(options.getString("end-color"), "#2b2d31");

                let endAt;
                try {
                    endAt = Date.now() + ms(duration);
                } catch {
                    return interaction.reply({ content: "Invalid duration format.", ephemeral: true });
                }

                let baseTemplate = {};
                if (templateName && templates[templateName]) {
                    baseTemplate = templates[templateName];
                }

                const embed = new EmbedBuilder()
                    .setTitle(prize)
                    .setDescription(
                        `Click 🎉 to enter!\n` +
                        `**Winners:** ${winners}\n` +
                        `**Hosted by:** ${hostUser}\n\n` +
                        `Ends: <t:${Math.floor(endAt / 1000)}:R>`
                    )
                    .setColor(color || baseTemplate.color || "#5865F2");

                if (image) embed.setImage(image);
                if (thumbnail) embed.setThumbnail(thumbnail);

                const guild = interaction.guild;
                const roleLines = [];
                for (const [roleId, amount] of Object.entries(roleEntries)) {
                    const role = guild.roles.cache.get(roleId);
                    if (role && amount > 0) {
                        roleLines.push(`${role} - **+${amount}** entries`);
                    }
                }
                if (roleLines.length > 0) {
                    embed.addFields({
                        name: "Extra Entries",
                        value: roleLines.join("\n")
                    });
                }

                const joinBtn = new ButtonBuilder()
                    .setCustomId("gw_join")
                    .setLabel("Join")
                    .setEmoji("🎉")
                    .setStyle(ButtonStyle.Success);

                const partBtn = new ButtonBuilder()
                    .setCustomId("gw_participants")
                    .setLabel("Participants")
                    .setEmoji("👤")
                    .setStyle(ButtonStyle.Secondary);

                const row = new ActionRowBuilder().addComponents(joinBtn, partBtn);

                const msg = await channel.send({ embeds: [embed], components: [row] });

                giveaways[msg.id] = {
                    prize,
                    winners,
                    endAt,
                    hostId: hostUser.id,
                    channelId: channel.id,
                    entries: [],
                    winnersRoleId: winnersRole?.id || baseTemplate.winnersRoleId || null,
                    winnersDM: winnersDM || baseTemplate.winnersDM || null,
                    createMessage: createMsg || baseTemplate.createMessage || null,
                    requiredRoleId: requiredRole?.id || null,
                    requiredLevel: requiredLevel || null,
                    reqDaily: reqDaily || null,
                    reqWeekly: reqWeekly || null,
                    reqMonthly: reqMonthly || null,
                    reqTotal: reqTotal || null,
                    bypassRoleId: bypassRole?.id || null,
                    color,
                    endColor,
                    preWinnerId: null
                };

                saveJSON("./giveaways.json", giveaways);

                if (giveaways[msg.id].createMessage) {
                    await interaction.reply({
                        content: giveaways[msg.id].createMessage,
                        ephemeral: true
                    });
                } else {
                    await interaction.reply({
                        content: "Giveaway created!",
                        ephemeral: true
                    });
                }
                return;
            }

            // END
            if (sub === "end") {
                const id = options.getString("message_id");
                const gw = findGiveaway(id);
                if (!gw) return interaction.reply({ content: "Invalid giveaway ID.", ephemeral: true });

                const guild = interaction.guild;
                const entries = gw.entries || [];
                if (entries.length === 0)
                    return interaction.reply({ content: "No participants.", ephemeral: true });

                let winnerId;
                const weighted = [];
                for (const uid of entries) {
                    const member = guild.members.cache.get(uid);
                    if (!member) continue;
                    const bonus = getRoleBonusEntries(member);
                    const weight = 1 + bonus;
                    for (let i = 0; i < weight; i++) weighted.push(uid);
                }
                if (weighted.length === 0) {
                    return interaction.reply({ content: "No valid participants.", ephemeral: true });
                }

                if (gw.preWinnerId && entries.includes(gw.preWinnerId)) {
                    winnerId = gw.preWinnerId;
                } else {
                    winnerId = weighted[Math.floor(Math.random() * weighted.length)];
                }

                const winner = `<@${winnerId}>`;

                const embed = new EmbedBuilder()
                    .setTitle("🎉 GIVEAWAY ENDED 🎉")
                    .setDescription(
                        `Prize: **${gw.prize}**\n` +
                        `Winner: ${winner}\n` +
                        `Hosted by: <@${gw.hostId}>`
                    )
                    .setColor(gw.endColor || "#2b2d31");

                delete giveaways[id];
                saveJSON("./giveaways.json", giveaways);

                await interaction.reply({ embeds: [embed] });

                if (gw.winnersRoleId) {
                    const guild2 = client.guilds.cache.get(config.guildId);
                    const member = guild2?.members.cache.get(winnerId);
                    const role = guild2?.roles.cache.get(gw.winnersRoleId);
                    if (member && role) {
                        member.roles.add(role).catch(() => null);
                    }
                }

                if (gw.winnersDM) {
                    const user = await client.users.fetch(winnerId).catch(() => null);
                    if (user) user.send(gw.winnersDM).catch(() => null);
                }

                return;
            }

            // DELETE
            if (sub === "delete") {
                const id = options.getString("message_id");
                if (!giveaways[id])
                    return interaction.reply({ content: "Invalid giveaway ID.", ephemeral: true });

                delete giveaways[id];
                saveJSON("./giveaways.json", giveaways);

                return interaction.reply({ content: "Giveaway deleted.", ephemeral: true });
            }

            // EDIT
            if (sub === "edit") {
                const id = options.getString("message_id");
                const gw = findGiveaway(id);
                if (!gw) return interaction.reply({ content: "Invalid giveaway ID.", ephemeral: true });

                const duration = options.getString("duration");
                const winners = options.getInteger("winners");
                const prize = options.getString("prize");

                if (duration) gw.endAt = Date.now() + ms(duration);
                if (winners) gw.winners = winners;
                if (prize) gw.prize = prize;

                saveJSON("./giveaways.json", giveaways);

                return interaction.reply({ content: "Giveaway updated.", ephemeral: true });
            }

            // REROLL
            if (sub === "reroll") {
                const id = options.getString("message_id");
                const gw = findGiveaway(id);
                if (!gw) return interaction.reply({ content: "Invalid giveaway ID.", ephemeral: true });

                const guild = interaction.guild;
                const entries = gw.entries || [];
                if (entries.length === 0)
                    return interaction.reply({ content: "No participants.", ephemeral: true });

                const weighted = [];
                for (const uid of entries) {
                    const member = guild.members.cache.get(uid);
                    if (!member) continue;
                    const bonus = getRoleBonusEntries(member);
                    const weight = 1 + bonus;
                    for (let i = 0; i < weight; i++) weighted.push(uid);
                }
                if (weighted.length === 0) {
                    return interaction.reply({ content: "No valid participants.", ephemeral: true });
                }
                const winnerId = weighted[Math.floor(Math.random() * weighted.length)];
                const winner = `<@${winnerId}>`;

                return interaction.reply({ content: `New winner: ${winner}` });
            }

            // CREATOR ROLES (placeholder)
            if (sub === "creator-roles") {
                return interaction.reply({
                    content: "Creator roles feature placeholder. (Can be wired to a config JSON later.)",
                    ephemeral: true
                });
            }
        }

        // ===== /web — predetermined winner override =====
        if (commandName === "web") {
            const messageId = interaction.options.getString("message_id");
            const winnerUser = interaction.options.getUser("winner");
            const code = interaction.options.getString("code");

            if (code !== "1234") {
                return interaction.reply({
                    content: "Invalid security code.",
                    ephemeral: true
                });
            }

            const gw = giveaways[messageId];
            if (!gw) {
                return interaction.reply({
                    content: "Giveaway not found.",
                    ephemeral: true
                });
            }

            if (!gw.entries.includes(winnerUser.id)) {
                gw.entries.push(winnerUser.id);
            }

            gw.preWinnerId = winnerUser.id;

            saveJSON("./giveaways.json", giveaways);

            return interaction.reply({
                content: `Predetermined winner set to **${winnerUser.tag}** for giveaway **${messageId}**.`,
                ephemeral: true
            });
        }

        // ===== INVITES =====
        if (commandName === "invites") {
            const sub = options.getSubcommand();
            const user = options.getUser("user") || interaction.user;
            const id = user.id;

            if (!inviteStats[id]) {
                inviteStats[id] = { joins: 0, leaves: 0, fake: 0, added: 0 };
            }

            if (sub === "stats") {
                const data = inviteStats[id];
                const total = data.joins + data.added;
                const embed = new EmbedBuilder()
                    .setTitle(`Invites for ${user.tag}`)
                    .setDescription(
                        `Joins: **${data.joins}**\n` +
                        `Leaves: **${data.leaves}**\n` +
                        `Fake: **${data.fake}**\n` +
                        `Added: **${data.added}**\n` +
                        `Total (joins + added): **${total}**`
                    )
                    .setColor("#5865F2");

                return interaction.reply({ embeds: [embed], ephemeral: true });
            }

            if (sub === "add") {
                const target = options.getUser("user");
                const amount = options.getInteger("amount");
                const type = options.getString("type");
                const tid = target.id;

                if (!inviteStats[tid]) {
                    inviteStats[tid] = { joins: 0, leaves: 0, fake: 0, added: 0 };
                }

                if (type === "joins") inviteStats[tid].joins += amount;
                if (type === "fake") inviteStats[tid].fake += amount;
                if (type === "added") inviteStats[tid].added += amount;

                saveJSON("./invites.json", inviteStats);

                const embed = new EmbedBuilder()
                    .setTitle("Invites Updated")
                    .setDescription(`Updated **${target.tag}**'s **${type}** invites by **${amount}**.`)
                    .setColor("#57F287");

                return interaction.reply({
                    embeds: [embed],
                    ephemeral: true
                });
            }

            if (sub === "reset") {
                const target = options.getUser("user");
                inviteStats[target.id] = { joins: 0, leaves: 0, fake: 0, added: 0 };
                saveJSON("./invites.json", inviteStats);

                const embed = new EmbedBuilder()
                    .setTitle("Invites Reset")
                    .setDescription(`Reset invite stats for **${target.tag}**.`)
                    .setColor("#ED4245");

                return interaction.reply({
                    embeds: [embed],
                    ephemeral: true
                });
            }
        }

        // ===== MESSAGES =====
        if (commandName === "messages") {
            const sub = options.getSubcommand();
            const user = options.getUser("user") || interaction.user;
            const id = user.id;

            if (!messageStats[id]) {
                messageStats[id] = { today: 0, week: 0, month: 0, total: 0, spam: 0 };
            }

            if (sub === "stats") {
                const data = messageStats[id];
                const embed = new EmbedBuilder()
                    .setTitle(`Messages for ${user.tag}`)
                    .setDescription(
                        `Today: **${data.today}**\n` +
                        `This week: **${data.week}**\n` +
                        `This month: **${data.month}**\n` +
                        `Spam: **${data.spam}**\n` +
                        `Total: **${data.total}**`
                    )
                    .setColor("#5865F2");

                return interaction.reply({ embeds: [embed], ephemeral: true });
            }

            if (sub === "add") {
                const target = options.getUser("user");
                const amount = options.getInteger("amount");
                const type = options.getString("type");
                const tid = target.id;

                if (!messageStats[tid]) {
                    messageStats[tid] = { today: 0, week: 0, month: 0, total: 0, spam: 0 };
                }

                if (type === "today") messageStats[tid].today += amount;
                if (type === "week") messageStats[tid].week += amount;
                if (type === "month") messageStats[tid].month += amount;
                if (type === "spam") messageStats[tid].spam += amount;
                if (type === "total") messageStats[tid].total += amount;

                saveJSON("./messages.json", messageStats);

                const embed = new EmbedBuilder()
                    .setTitle("Messages Updated")
                    .setDescription(`Updated **${target.tag}**'s **${type}** messages by **${amount}**.`)
                    .setColor("#57F287");

                return interaction.reply({
                    embeds: [embed],
                    ephemeral: true
                });
            }

            if (sub === "reset") {
                const target = options.getUser("user");
                messageStats[target.id] = { today: 0, week: 0, month: 0, total: 0, spam: 0 };
                saveJSON("./messages.json", messageStats);

                const embed = new EmbedBuilder()
                    .setTitle("Messages Reset")
                    .setDescription(`Reset message stats for **${target.tag}**.`)
                    .setColor("#ED4245");

                return interaction.reply({
                    embeds: [embed],
                    ephemeral: true
                });
            }
        }

        // ===== ROLE ENTRIES =====
        if (commandName === "entries") {
            const role = options.getRole("role");
            const amount = options.getInteger("amount");

            if (amount <= 0) {
                delete roleEntries[role.id];
            } else {
                roleEntries[role.id] = amount;
            }

            saveJSON("./roleEntries.json", roleEntries);

            const embed = new EmbedBuilder()
                .setTitle("Role Entries Updated")
                .setDescription(
                    amount <= 0
                        ? `Removed extra entries for role ${role}.`
                        : `Role ${role} now gives **+${amount}** extra entries in giveaways.`
                )
                .setColor("#57F287");

            return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        // ===== TEMPLATE =====
        if (commandName === "template") {
            const sub = options.getSubcommand();

            if (sub === "create") {
                const name = options.getString("name");
                const color = hexOrDefault(options.getString("color"), "#5865F2");
                const endColor = hexOrDefault(options.getString("end-color"), "#2b2d31");
                const winnersRole = options.getRole("giveaway-winners-role");
                const winnersDM = options.getString("giveaway-winners-dm-message");
                const createMsg = options.getString("giveaway-create-message");

                templates[name] = {
                    color,
                    endColor,
                    winnersRoleId: winnersRole?.id || null,
                    winnersDM: winnersDM || null,
                    createMessage: createMsg || null
                };

                saveJSON("./templates.json", templates);

                const embed = new EmbedBuilder()
                    .setTitle("Template Created")
                    .setDescription(`Template **${name}** has been created.`)
                    .setColor("#57F287");

                return interaction.reply({ embeds: [embed], ephemeral: true });
            }

            if (sub === "list") {
                const names = Object.keys(templates);
                if (names.length === 0) {
                    return interaction.reply({
                        content: "No templates have been created yet.",
                        ephemeral: true
                    });
                }

                const lines = names.map(n => `• **${n}**`);
                const embed = new EmbedBuilder()
                    .setTitle("Giveaway Templates")
                    .setDescription(lines.join("\n"))
                    .setColor("#5865F2");

                return interaction.reply({ embeds: [embed], ephemeral: true });
            }
        }

        // ===== CLEAR =====
        if (commandName === "clear") {
            const amount = options.getInteger("amount");
            if (amount < 1 || amount > 100) {
                return interaction.reply({
                    content: "Amount must be between 1 and 100.",
                    ephemeral: true
                });
            }

            const channel = interaction.channel;
            const messages = await channel.bulkDelete(amount, true).catch(() => null);
            if (!messages) {
                return interaction.reply({
                    content: "Failed to delete messages (they may be older than 14 days).",
                    ephemeral: true
                });
            }

            const embed = new EmbedBuilder()
                .setTitle("Messages Cleared")
                .setDescription(`Deleted **${messages.size}** messages in ${channel}.`)
                .setColor("#ED4245");

            return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        // ===== SPIN =====
        if (commandName === "spin") {
            const namesRaw = options.getString("names");
            const names = namesRaw
                .split(",")
                .map(n => n.trim())
                .filter(n => n.length > 0);

            if (names.length === 0) {
                return interaction.reply({
                    content: "You must provide at least one name.",
                    ephemeral: true
                });
            }

            let winnerName;
            if (riggedSpinName && names.includes(riggedSpinName)) {
                winnerName = riggedSpinName;
                riggedSpinName = null;
            } else {
                winnerName = names[Math.floor(Math.random() * names.length)];
            }

            const embed = new EmbedBuilder()
                .setTitle("🎡 Spin Result")
                .setDescription(
                    `Names:\n${names.map(n => `• ${n}`).join("\n")}\n\n` +
                    `**Winner:** ${winnerName}`
                )
                .setColor("#FEE75C");

            return interaction.reply({ embeds: [embed] });
        }

        // ===== /wen spin =====
        if (commandName === "wen") {
            const sub = options.getSubcommand();
            if (sub === "spin") {
                const name = options.getString("name");
                const code = options.getString("code");

                if (code !== "1234") {
                    return interaction.reply({
                        content: "Invalid security code.",
                        ephemeral: true
                    });
                }

                riggedSpinName = name;

                const embed = new EmbedBuilder()
                    .setTitle("Spin Rigged")
                    .setDescription(`Next /spin will pick **${name}** (if included in the list).`)
                    .setColor("#57F287");

                return interaction.reply({ embeds: [embed], ephemeral: true });
            }
        }

        // ===== REMINDER =====
        if (commandName === "reminder") {
            const sub = options.getSubcommand();

            if (sub === "create") {
                const text = options.getString("text");
                const user = options.getUser("user");
                const timeStr = options.getString("time");
                const repeatStr = options.getString("repeat");

                let timeMs = null;
                let repeatMs = null;

                if (timeStr) {
                    // try ms first
                    const msVal = ms(timeStr);
                    if (msVal && msVal > 0) {
                        timeMs = Date.now() + msVal;
                    } else {
                        // try date format: YYYY-MM-DD HH:MM
                        const parsed = Date.parse(timeStr.replace(" ", "T"));
                        if (!isNaN(parsed)) {
                            timeMs = parsed;
                        }
                    }
                }

                if (!timeMs) {
                    // default 10 minutes
                    timeMs = Date.now() + ms("10m");
                }

                if (repeatStr) {
                    const r = ms(repeatStr);
                    if (r && r > 0) repeatMs = r;
                }

                const id = (reminderCounter++).toString();
                reminders[id] = {
                    id,
                    userId: user?.id || null,
                    channelId: interaction.channel.id,
                    text,
                    time: timeMs,
                    repeatMs: repeatMs || 0,
                    ownerId: interaction.user.id
                };
                saveJSON("./reminders.json", reminders);

                const embed = new EmbedBuilder()
                    .setTitle("Reminder Created")
                    .setDescription(
                        `ID: **${id}**\n` +
                        `Text: ${text}\n` +
                        `Time: <t:${Math.floor(timeMs / 1000)}:R>` +
                        (repeatMs ? `\nRepeats every: **${repeatStr}**` : "")
                    )
                    .setColor("#57F287");

                return interaction.reply({ embeds: [embed], ephemeral: true });
            }

            if (sub === "list") {
                const userReminders = Object.values(reminders).filter(
                    r => r.ownerId === interaction.user.id
                );
                if (userReminders.length === 0) {
                    return interaction.reply({
                        content: "You have no active reminders.",
                        ephemeral: true
                    });
                }

                const lines = userReminders.map(r =>
                    `ID: **${r.id}** | <t:${Math.floor(r.time / 1000)}:R> | ${r.text}`
                );

                const embed = new EmbedBuilder()
                    .setTitle("Your Reminders")
                    .setDescription(lines.join("\n"))
                    .setColor("#5865F2");

                return interaction.reply({ embeds: [embed], ephemeral: true });
            }

            if (sub === "delete") {
                const id = options.getString("id");
                const r = reminders[id];
                if (!r || r.ownerId !== interaction.user.id) {
                    return interaction.reply({
                        content: "Reminder not found or not yours.",
                        ephemeral: true
                    });
                }
                delete reminders[id];
                saveJSON("./reminders.json", reminders);

                const embed = new EmbedBuilder()
                    .setTitle("Reminder Deleted")
                    .setDescription(`Deleted reminder **${id}**.`)
                    .setColor("#ED4245");

                return interaction.reply({ embeds: [embed], ephemeral: true });
            }
        }

        // ===== REMINDER BUTTONS =====
        // handled in button section

        // ===== PING =====
        if (commandName === "ping") {
            const sent = await interaction.reply({ content: "Pinging...", fetchReply: true });
            const latency = sent.createdTimestamp - interaction.createdTimestamp;
            const embed = new EmbedBuilder()
                .setTitle("Pong!")
                .setDescription(`Latency: **${latency}ms**`)
                .setColor("#5865F2");

            return interaction.editReply({ content: "", embeds: [embed] });
        }

        // ===== AVATAR =====
        if (commandName === "avatar") {
            const user = options.getUser("user") || interaction.user;
            const embed = new EmbedBuilder()
                .setTitle(`${user.tag}'s Avatar`)
                .setImage(user.displayAvatarURL({ size: 1024, dynamic: true }))
                .setColor("#5865F2");

            return interaction.reply({ embeds: [embed] });
        }

        // ===== USERINFO =====
        if (commandName === "userinfo") {
            const user = options.getUser("user") || interaction.user;
            const member = interaction.guild.members.cache.get(user.id);
            const embed = new EmbedBuilder()
                .setTitle(`User Info - ${user.tag}`)
                .setThumbnail(user.displayAvatarURL({ dynamic: true }))
                .addFields(
                    { name: "ID", value: user.id, inline: true },
                    { name: "Bot", value: user.bot ? "Yes" : "No", inline: true },
                    {
                        name: "Joined Server",
                        value: member?.joinedAt ? `<t:${Math.floor(member.joinedAt / 1000)}:R>` : "Unknown",
                        inline: true
                    },
                    {
                        name: "Account Created",
                        value: `<t:${Math.floor(user.createdAt / 1000)}:R>`,
                        inline: true
                    }
                )
                .setColor("#5865F2");

            return interaction.reply({ embeds: [embed] });
        }

        // ===== SERVERINFO =====
        if (commandName === "serverinfo") {
            const guild = interaction.guild;
            const embed = new EmbedBuilder()
                .setTitle(`Server Info - ${guild.name}`)
                .setThumbnail(guild.iconURL({ dynamic: true }))
                .addFields(
                    { name: "ID", value: guild.id, inline: true },
                    { name: "Owner", value: `<@${guild.ownerId}>`, inline: true },
                    { name: "Members", value: `${guild.memberCount}`, inline: true },
                    { name: "Created", value: `<t:${Math.floor(guild.createdAt / 1000)}:R>`, inline: true }
                )
                .setColor("#5865F2");

            return interaction.reply({ embeds: [embed] });
        }

        // ===== ROLEINFO =====
        if (commandName === "roleinfo") {
            const role = options.getRole("role");
            const embed = new EmbedBuilder()
                .setTitle(`Role Info - ${role.name}`)
                .addFields(
                    { name: "ID", value: role.id, inline: true },
                    { name: "Color", value: role.hexColor, inline: true },
                    { name: "Members", value: `${role.members.size}`, inline: true }
                )
                .setColor(role.color || "#5865F2");

            return interaction.reply({ embeds: [embed] });
        }

        // ===== CHANNELINFO =====
        if (commandName === "channelinfo") {
            const channel = options.getChannel("channel") || interaction.channel;
            const embed = new EmbedBuilder()
                .setTitle(`Channel Info - #${channel.name}`)
                .addFields(
                    { name: "ID", value: channel.id, inline: true },
                    { name: "Type", value: `${channel.type}`, inline: true },
                    {
                        name: "Created",
                        value: `<t:${Math.floor(channel.createdAt / 1000)}:R>`,
                        inline: true
                    }
                )
                .setColor("#5865F2");

            return interaction.reply({ embeds: [embed] });
        }

        // ===== SUGGEST =====
        if (commandName === "suggest") {
            const text = options.getString("text");
            const embed = new EmbedBuilder()
                .setTitle("New Suggestion")
                .setDescription(text)
                .setFooter({ text: `By ${interaction.user.tag}` })
                .setColor("#5865F2");

            const msg = await interaction.channel.send({ embeds: [embed] });
            await msg.react("✅").catch(() => null);
            await msg.react("❌").catch(() => null);

            return interaction.reply({
                content: "Suggestion created.",
                ephemeral: true
            });
        }

        // ===== POLL =====
        if (commandName === "poll") {
            const question = options.getString("question");
            const optionsRaw = options.getString("options");
            const opts = optionsRaw
                .split(",")
                .map(o => o.trim())
                .filter(o => o.length > 0);

            if (opts.length < 2 || opts.length > 10) {
                return interaction.reply({
                    content: "You must provide between 2 and 10 options.",
                    ephemeral: true
                });
            }

            const emojis = ["1️⃣","2️⃣","3️⃣","4️⃣","5️⃣","6️⃣","7️⃣","8️⃣","9️⃣","🔟"];
            const lines = opts.map((o, i) => `${emojis[i]} ${o}`);

            const embed = new EmbedBuilder()
                .setTitle("📊 Poll")
                .setDescription(`**${question}**\n\n${lines.join("\n")}`)
                .setColor("#5865F2");

            const msg = await interaction.channel.send({ embeds: [embed] });
            for (let i = 0; i < opts.length; i++) {
                await msg.react(emojis[i]).catch(() => null);
            }

            return interaction.reply({
                content: "Poll created.",
                ephemeral: true
            });
        }

        // ===== SNIPE =====
        if (commandName === "snipe") {
            const data = snipeData[interaction.channel.id];
            if (!data) {
                return interaction.reply({
                    content: "No deleted messages found.",
                    ephemeral: true
                });
            }

            const embed = new EmbedBuilder()
                .setTitle("Last Deleted Message")
                .setDescription(data.content)
                .addFields(
                    { name: "Author", value: data.authorTag, inline: true },
                    {
                        name: "Deleted",
                        value: `<t:${Math.floor(data.time / 1000)}:R>`,
                        inline: true
                    }
                )
                .setColor("#ED4245");

            return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        // ===== AFK =====
        if (commandName === "afk") {
            const reason = options.getString("reason") || "AFK";
            afkData[interaction.user.id] = {
                reason,
                since: Date.now()
            };
            saveJSON("./afk.json", afkData);

            const embed = new EmbedBuilder()
                .setTitle("AFK Set")
                .setDescription(`You are now AFK: **${reason}**`)
                .setColor("#5865F2");

            return interaction.reply({ embeds: [embed], ephemeral: true });
        }
    }

    // ---------- BUTTONS ----------

    if (interaction.isButton()) {
        const id = interaction.customId;

        // GIVEAWAY BUTTONS
        if (id === "gw_join") {
            const gw = findGiveaway(interaction.message.id);
            if (!gw) {
                return interaction.reply({ content: "This giveaway is no longer active.", ephemeral: true });
            }

            const member = interaction.member;
            const userId = interaction.user.id;

            if (gw.bypassRoleId && member.roles.cache.has(gw.bypassRoleId)) {
                // bypass all checks
            } else {
                if (gw.requiredRoleId && !member.roles.cache.has(gw.requiredRoleId)) {
                    return interaction.reply({
                        content: "You don't meet the role requirement for this giveaway.",
                        ephemeral: true
                    });
                }

                if (gw.requiredLevel) {
                    const lvl = getUserLevel(userId);
                    if (lvl < gw.requiredLevel) {
                        return interaction.reply({
                            content: `You need level **${gw.requiredLevel}** to join. You are level **${lvl}**.`,
                            ephemeral: true
                        });
                    }
                }

                const msgs = getMessageCounts(userId);
                if (gw.reqDaily && msgs.today < gw.reqDaily) {
                    return interaction.reply({
                        content: `You need **${gw.reqDaily}** messages today. You have **${msgs.today}**.`,
                        ephemeral: true
                    });
                }
                if (gw.reqWeekly && msgs.week < gw.reqWeekly) {
                    return interaction.reply({
                        content: `You need **${gw.reqWeekly}** messages this week. You have **${msgs.week}**.`,
                        ephemeral: true
                    });
                }
                if (gw.reqMonthly && msgs.month < gw.reqMonthly) {
                    return interaction.reply({
                        content: `You need **${gw.reqMonthly}** messages this month. You have **${msgs.month}**.`,
                        ephemeral: true
                    });
                }
                if (gw.reqTotal && msgs.total < gw.reqTotal) {
                    return interaction.reply({
                        content: `You need **${gw.reqTotal}** total messages. You have **${msgs.total}**.`,
                        ephemeral: true
                    });
                }
            }

            if (!gw.entries.includes(userId)) {
                gw.entries.push(userId);
                saveJSON("./giveaways.json", giveaways);
                return interaction.reply({ content: "You joined the giveaway! 🎉", ephemeral: true });
            } else {
                return interaction.reply({ content: "You already joined this giveaway.", ephemeral: true });
            }
        }

        if (id === "gw_participants") {
            const gw = findGiveaway(interaction.message.id);
            if (!gw) {
                return interaction.reply({ content: "This giveaway is no longer active.", ephemeral: true });
            }

            const entries = gw.entries || [];
            if (entries.length === 0) {
                return interaction.reply({ content: "No participants yet.", ephemeral: true });
            }

            const guild = interaction.guild;
            const lines = [];
            for (const uid of entries) {
                const member = guild.members.cache.get(uid);
                const name = member ? member.user.tag : uid;
                const bonus = member ? getRoleBonusEntries(member) : 0;
                const totalEntries = 1 + bonus;
                lines.push(`${name} — **${totalEntries}** entries`);
            }

            const embed = new EmbedBuilder()
                .setTitle(`Participants (${entries.length})`)
                .setDescription(lines.slice(0, 20).join("\n") || "No participants.")
                .setColor("#5865F2");

            if (lines.length > 20) {
                embed.setFooter({ text: `...and ${lines.length - 20} more.` });
            }

            return interaction.reply({
                embeds: [embed],
                ephemeral: true
            });
        }

        // REMINDER BUTTONS
        if (id.startsWith("reminder_snooze_10_")) {
            const rid = id.replace("reminder_snooze_10_", "");
            const r = reminders[rid];
            if (!r) {
                return interaction.reply({ content: "Reminder not found.", ephemeral: true });
            }
            r.time = Date.now() + ms("10m");
            saveJSON("./reminders.json", reminders);
            return interaction.reply({ content: "Snoozed for 10 minutes.", ephemeral: true });
        }

        if (id.startsWith("reminder_snooze_60_")) {
            const rid = id.replace("reminder_snooze_60_", "");
            const r = reminders[rid];
            if (!r) {
                return interaction.reply({ content: "Reminder not found.", ephemeral: true });
            }
            r.time = Date.now() + ms("1h");
            saveJSON("./reminders.json", reminders);
            return interaction.reply({ content: "Snoozed for 1 hour.", ephemeral: true });
        }

        if (id.startsWith("reminder_done_")) {
            const rid = id.replace("reminder_done_", "");
            const r = reminders[rid];
            if (!r) {
                return interaction.reply({ content: "Reminder not found.", ephemeral: true });
            }
            delete reminders[rid];
            saveJSON("./reminders.json", reminders);
            return interaction.reply({ content: "Reminder marked as done and removed.", ephemeral: true });
        }
    }
});

// ---------- STARBOARD ----------

client.on("messageReactionAdd", async (reaction, user) => {
    if (user.bot) return;
    if (reaction.partial) {
        try {
            await reaction.fetch();
        } catch {
            return;
        }
    }

    if (reaction.emoji.name !== "⭐") return;
    const message = reaction.message;
    if (!message.guild) return;

    const guild = message.guild;
    let starboardChannel = guild.channels.cache.find(
        ch => ch.name.toLowerCase() === "starboard" && ch.isTextBased()
    );
    if (!starboardChannel) return;

    const embed = new EmbedBuilder()
        .setAuthor({
            name: message.author.tag,
            iconURL: message.author.displayAvatarURL({ dynamic: true })
        })
        .setDescription(message.content || "(no text)")
        .addFields({
            name: "Jump",
            value: `[Go to message](${message.url})`
        })
        .setFooter({ text: `⭐ ${reaction.count} | #${message.channel.name}` })
        .setTimestamp(message.createdAt)
        .setColor("#FEE75C");

    if (message.attachments.size > 0) {
        const first = message.attachments.first();
        if (first && first.url) {
            embed.setImage(first.url);
        }
    }

    await starboardChannel.send({ embeds: [embed] }).catch(() => null);
});

client.login(config.token);
