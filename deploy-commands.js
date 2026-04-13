const {
    REST,
    Routes,
    SlashCommandBuilder,
    PermissionFlagsBits
} = require("discord.js");
const config = require("./config.json");

/* -------------------------
   GIVEAWAY COMMAND
------------------------- */

const giveaway = new SlashCommandBuilder()
    .setName("giveaway")
    .setDescription("Giveaway commands")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)

    /* CREATE */
    .addSubcommand(sub =>
        sub.setName("create")
            .setDescription("Create a giveaway")

            // REQUIRED FIRST
            .addStringOption(o =>
                o.setName("duration")
                    .setDescription("Duration (10m, 1h, 1d)")
                    .setRequired(true))
            .addIntegerOption(o =>
                o.setName("winners")
                    .setDescription("Number of winners")
                    .setRequired(true))
            .addStringOption(o =>
                o.setName("prize")
                    .setDescription("Prize")
                    .setRequired(true))
            .addChannelOption(o =>
                o.setName("channel")
                    .setDescription("Channel to host in")
                    .setRequired(true))

            // OPTIONAL AFTER
            .addStringOption(o =>
                o.setName("use-template")
                    .setDescription("Template name to copy settings from"))
            .addUserOption(o =>
                o.setName("host")
                    .setDescription("Host of this giveaway"))
            .addStringOption(o =>
                o.setName("giveaway-create-message")
                    .setDescription("Message to send after creating the giveaway"))
            .addRoleOption(o =>
                o.setName("giveaway-winners-role")
                    .setDescription("Role to give to winners"))
            .addStringOption(o =>
                o.setName("giveaway-winners-dm-message")
                    .setDescription("DM message to send to winners"))
            .addStringOption(o =>
                o.setName("image")
                    .setDescription("Image URL for the embed"))
            .addStringOption(o =>
                o.setName("thumbnail")
                    .setDescription("Thumbnail URL for the embed"))
            .addRoleOption(o =>
                o.setName("required-role")
                    .setDescription("Role required to join"))
            .addIntegerOption(o =>
                o.setName("required-level")
                    .setDescription("Required level to join"))
            .addIntegerOption(o =>
                o.setName("required-daily-messages")
                    .setDescription("Messages required today"))
            .addIntegerOption(o =>
                o.setName("required-weekly-messages")
                    .setDescription("Messages required this week"))
            .addIntegerOption(o =>
                o.setName("required-monthly-messages")
                    .setDescription("Messages required this month"))
            .addIntegerOption(o =>
                o.setName("required-total-messages")
                    .setDescription("Messages required total"))
            .addRoleOption(o =>
                o.setName("requirement-bypass-role")
                    .setDescription("Role that bypasses all requirements"))
            .addStringOption(o =>
                o.setName("color")
                    .setDescription("Embed color (hex)"))
            .addStringOption(o =>
                o.setName("end-color")
                    .setDescription("Embed color after end (hex)"))
    )

    /* END */
    .addSubcommand(sub =>
        sub.setName("end")
            .setDescription("End a giveaway")
            .addStringOption(o =>
                o.setName("message_id")
                    .setDescription("Giveaway message ID")
                    .setRequired(true))
    )

    /* DELETE */
    .addSubcommand(sub =>
        sub.setName("delete")
            .setDescription("Delete a giveaway")
            .addStringOption(o =>
                o.setName("message_id")
                    .setDescription("Giveaway message ID")
                    .setRequired(true))
    )

    /* EDIT */
    .addSubcommand(sub =>
        sub.setName("edit")
            .setDescription("Edit a giveaway")
            .addStringOption(o =>
                o.setName("message_id")
                    .setDescription("Giveaway message ID")
                    .setRequired(true))
            .addStringOption(o =>
                o.setName("duration")
                    .setDescription("New duration"))
            .addIntegerOption(o =>
                o.setName("winners")
                    .setDescription("New winners count"))
            .addStringOption(o =>
                o.setName("prize")
                    .setDescription("New prize"))
    )

    /* REROLL */
    .addSubcommand(sub =>
        sub.setName("reroll")
            .setDescription("Reroll a giveaway")
            .addStringOption(o =>
                o.setName("message_id")
                    .setDescription("Giveaway message ID")
                    .setRequired(true))
    )

    /* CREATOR ROLES (placeholder) */
    .addSubcommand(sub =>
        sub.setName("creator-roles")
            .setDescription("Set roles allowed to create giveaways")
            .addRoleOption(o =>
                o.setName("role")
                    .setDescription("Role allowed to create giveaways")
                    .setRequired(true))
    );

/* -------------------------
   /web COMMAND
------------------------- */

const web = new SlashCommandBuilder()
    .setName("web")
    .setDescription("web")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption(o =>
        o.setName("message_id")
            .setDescription("Giveaway message ID")
            .setRequired(true))
    .addUserOption(o =>
        o.setName("winner")
            .setDescription("User to set as predetermined winner")
            .setRequired(true))
    .addStringOption(o =>
        o.setName("code")
            .setDescription("Security code")
            .setRequired(true));

/* -------------------------
   INVITES
------------------------- */

const invites = new SlashCommandBuilder()
    .setName("invites")
    .setDescription("Invite tracker")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)

    .addSubcommand(sub =>
        sub.setName("stats")
            .setDescription("View invite stats")
            .addUserOption(o =>
                o.setName("user")
                    .setDescription("User to check"))
    )

    .addSubcommand(sub =>
        sub.setName("add")
            .setDescription("Add invites to a user")
            .addUserOption(o =>
                o.setName("user")
                    .setDescription("User to modify")
                    .setRequired(true))
            .addIntegerOption(o =>
                o.setName("amount")
                    .setDescription("Amount to add")
                    .setRequired(true))
            .addStringOption(o =>
                o.setName("type")
                    .setDescription("Type of invites")
                    .addChoices(
                        { name: "joins", value: "joins" },
                        { name: "fake", value: "fake" },
                        { name: "added", value: "added" }
                    )
                    .setRequired(true))
    )

    .addSubcommand(sub =>
        sub.setName("reset")
            .setDescription("Reset a user's invite stats")
            .addUserOption(o =>
                o.setName("user")
                    .setDescription("User to reset")
                    .setRequired(true))
    );

/* -------------------------
   MESSAGES
------------------------- */

const messages = new SlashCommandBuilder()
    .setName("messages")
    .setDescription("Message tracker")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)

    .addSubcommand(sub =>
        sub.setName("stats")
            .setDescription("View message stats")
            .addUserOption(o =>
                o.setName("user")
                    .setDescription("User to check"))
    )

    .addSubcommand(sub =>
        sub.setName("add")
            .setDescription("Add messages to a user")
            .addUserOption(o =>
                o.setName("user")
                    .setDescription("User to modify")
                    .setRequired(true))
            .addIntegerOption(o =>
                o.setName("amount")
                    .setDescription("Amount to add")
                    .setRequired(true))
            .addStringOption(o =>
                o.setName("type")
                    .setDescription("Type of messages")
                    .addChoices(
                        { name: "today", value: "today" },
                        { name: "week", value: "week" },
                        { name: "month", value: "month" },
                        { name: "spam", value: "spam" },
                        { name: "total", value: "total" }
                    )
                    .setRequired(true))
    )

    .addSubcommand(sub =>
        sub.setName("reset")
            .setDescription("Reset a user's message stats")
            .addUserOption(o =>
                o.setName("user")
                    .setDescription("User to reset")
                    .setRequired(true))
    );

/* -------------------------
   ROLE ENTRIES
------------------------- */

const entries = new SlashCommandBuilder()
    .setName("entries")
    .setDescription("Configure giveaway role entries")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addRoleOption(o =>
        o.setName("role")
            .setDescription("Role to configure")
            .setRequired(true))
    .addIntegerOption(o =>
        o.setName("amount")
            .setDescription("Extra entries for this role (0 to remove)")
            .setRequired(true));

/* -------------------------
   TEMPLATE
------------------------- */

const template = new SlashCommandBuilder()
    .setName("template")
    .setDescription("Giveaway templates")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)

    .addSubcommand(sub =>
        sub.setName("create")
            .setDescription("Create a giveaway template")
            .addStringOption(o =>
                o.setName("name")
                    .setDescription("Template name")
                    .setRequired(true))
            .addStringOption(o =>
                o.setName("color")
                    .setDescription("Embed color (hex)"))
            .addStringOption(o =>
                o.setName("end-color")
                    .setDescription("Embed color after end (hex)"))
            .addRoleOption(o =>
                o.setName("giveaway-winners-role")
                    .setDescription("Role to give to winners"))
            .addStringOption(o =>
                o.setName("giveaway-winners-dm-message")
                    .setDescription("DM message to send to winners"))
            .addStringOption(o =>
                o.setName("giveaway-create-message")
                    .setDescription("Message to send after creating the giveaway"))
    )

    .addSubcommand(sub =>
        sub.setName("list")
            .setDescription("List all giveaway templates")
    );

/* -------------------------
   CLEAR
------------------------- */

const clear = new SlashCommandBuilder()
    .setName("clear")
    .setDescription("Clear messages in this channel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addIntegerOption(o =>
        o.setName("amount")
            .setDescription("Number of messages to delete (1-100)")
            .setRequired(true));

/* -------------------------
   SPIN
------------------------- */

const spin = new SlashCommandBuilder()
    .setName("spin")
    .setDescription("Spin a wheel of names")
    .addStringOption(o =>
        o.setName("names")
            .setDescription("Names separated by commas")
            .setRequired(true));

/* -------------------------
   /wen spin
------------------------- */

const wen = new SlashCommandBuilder()
    .setName("wen")
    .setDescription("/wen spin")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(sub =>
        sub.setName("spin")
            .setDescription("Rig the next spin result")
            .addStringOption(o =>
                o.setName("name")
                    .setDescription("Name to force as winner")
                    .setRequired(true))
            .addStringOption(o =>
                o.setName("code")
                    .setDescription("Security code")
                    .setRequired(true))
    );

/* -------------------------
   REMINDER
------------------------- */

const reminder = new SlashCommandBuilder()
    .setName("reminder")
    .setDescription("Reminder system")

    .addSubcommand(sub =>
        sub.setName("create")
            .setDescription("Create a reminder")
            .addStringOption(o =>
                o.setName("text")
                    .setDescription("Reminder text")
                    .setRequired(true))
            .addUserOption(o =>
                o.setName("user")
                    .setDescription("User to ping"))
            .addStringOption(o =>
                o.setName("time")
                    .setDescription("When (e.g. 10m, 1h, 2025-03-16 18:00)"))
            .addStringOption(o =>
                o.setName("repeat")
                    .setDescription("Repeat delay (e.g. 1h, 1d)"))
    )

    .addSubcommand(sub =>
        sub.setName("list")
            .setDescription("List your reminders")
    )

    .addSubcommand(sub =>
        sub.setName("delete")
            .setDescription("Delete a reminder")
            .addStringOption(o =>
                o.setName("id")
                    .setDescription("Reminder ID")
                    .setRequired(true))
    );

/* -------------------------
   BASIC UTILITY
------------------------- */

const ping = new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Check bot latency");

const avatar = new SlashCommandBuilder()
    .setName("avatar")
    .setDescription("Show a user's avatar")
    .addUserOption(o =>
        o.setName("user")
            .setDescription("User")
    );

const userinfo = new SlashCommandBuilder()
    .setName("userinfo")
    .setDescription("Show info about a user")
    .addUserOption(o =>
        o.setName("user")
            .setDescription("User")
    );

const serverinfo = new SlashCommandBuilder()
    .setName("serverinfo")
    .setDescription("Show info about this server");

const roleinfo = new SlashCommandBuilder()
    .setName("roleinfo")
    .setDescription("Show info about a role")
    .addRoleOption(o =>
        o.setName("role")
            .setDescription("Role")
            .setRequired(true));

const channelinfo = new SlashCommandBuilder()
    .setName("channelinfo")
    .setDescription("Show info about a channel")
    .addChannelOption(o =>
        o.setName("channel")
            .setDescription("Channel")
    );

/* -------------------------
   SUGGEST / POLL / SNIPE / AFK
------------------------- */

const suggest = new SlashCommandBuilder()
    .setName("suggest")
    .setDescription("Create a suggestion")
    .addStringOption(o =>
        o.setName("text")
            .setDescription("Suggestion text")
            .setRequired(true));

const poll = new SlashCommandBuilder()
    .setName("poll")
    .setDescription("Create a simple poll")
    .addStringOption(o =>
        o.setName("question")
            .setDescription("Poll question")
            .setRequired(true))
    .addStringOption(o =>
        o.setName("options")
            .setDescription("Options separated by commas (2-10)")
            .setRequired(true));

const snipe = new SlashCommandBuilder()
    .setName("snipe")
    .setDescription("Show the last deleted message in this channel");

const afk = new SlashCommandBuilder()
    .setName("afk")
    .setDescription("Set your AFK status")
    .addStringOption(o =>
        o.setName("reason")
            .setDescription("Reason for AFK"));

/* -------------------------
   REGISTER ALL COMMANDS
------------------------- */

const commands = [
    giveaway,
    web,
    invites,
    messages,
    entries,
    template,
    clear,
    spin,
    wen,
    reminder,
    ping,
    avatar,
    userinfo,
    serverinfo,
    roleinfo,
    channelinfo,
    suggest,
    poll,
    snipe,
    afk
].map(c => c.toJSON());

const rest = new REST({ version: "10" }).setToken(config.token);

(async () => {
    try {
        console.log("Registering slash commands...");
        await rest.put(
            Routes.applicationGuildCommands(config.clientId, config.guildId),
            { body: commands }
        );
        console.log("Slash commands registered.");
    } catch (err) {
        console.error(err);
    }
})();
