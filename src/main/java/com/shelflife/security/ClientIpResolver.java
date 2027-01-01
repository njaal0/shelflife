package com.shelflife.security;

import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

/**
 * Determines which client a request comes from, as a rate-limit key.
 *
 * <p>The key is the client's IP address, except that an IPv6 address is cut to its /64 prefix: that
 * is the smallest block a customer normally gets, and they can use any address in it.
 *
 * <p>Anyone can send an {@code X-Forwarded-For} header, so it is ignored unless
 * {@code app.rate-limit.trusted-proxy-count} says how many proxies sit in front of the app. Each
 * of them appends the address it received the request from, so with N proxies the Nth address from
 * the right is the last one that a client cannot fake.
 */
@Component
public class ClientIpResolver {

    private static final String FORWARDED_FOR_HEADER = "X-Forwarded-For";
    private static final String OCTET = "(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
    private static final Pattern IPV4 = Pattern.compile("(" + OCTET + "\\.){3}" + OCTET);
    private static final Pattern IPV6_CHARACTERS = Pattern.compile("[0-9A-Fa-f:.]+");

    private static final Logger log = LoggerFactory.getLogger(ClientIpResolver.class);

    private final int trustedProxyCount;
    private final AtomicBoolean warnedAboutProxy = new AtomicBoolean();

    /**
     * Creates a resolver for a given proxy setup.
     *
     * @param trustedProxyCount number of proxies in front of the app; 0 ignores the header
     */
    public ClientIpResolver(@Value("${app.rate-limit.trusted-proxy-count:0}") int trustedProxyCount) {
        this.trustedProxyCount = trustedProxyCount;
    }

    /**
     * Returns the key for the client that sent a request.
     *
     * @param request incoming request
     * @return an IPv4 address or IPv6 /64 prefix. It comes from the outermost trusted proxy, or from
     *         the socket when no proxy is trusted or the header has no valid address at that position
     */
    public String resolve(HttpServletRequest request) {
        if (trustedProxyCount <= 0 && request.getHeader(FORWARDED_FOR_HEADER) != null
                && warnedAboutProxy.compareAndSet(false, true)) {
            log.warn("Ignoring the X-Forwarded-For header. If the app runs behind a proxy, set "
                    + "APP_RATE_LIMIT_TRUSTED_PROXY_COUNT, or all its users share one rate limit.");
        }
        String forwarded = trustedProxyCount <= 0 ? null : toKey(forwardedAddress(request));
        if (forwarded != null) {
            return forwarded;
        }
        String socket = toKey(request.getRemoteAddr());
        return socket == null ? request.getRemoteAddr() : socket;
    }

    private String forwardedAddress(HttpServletRequest request) {
        // Proxies may extend the existing header or add another line; the order is the same.
        List<String> addresses = Collections.list(request.getHeaders(FORWARDED_FOR_HEADER)).stream()
                .flatMap(line -> Arrays.stream(line.split(",", -1)))
                .map(String::trim)
                .toList();
        return addresses.size() < trustedProxyCount ? null : addresses.get(addresses.size() - trustedProxyCount);
    }

    /**
     * Turns an address literal into a key without ever looking up a host name.
     *
     * @return null when the value is not an IP address
     */
    private static String toKey(String value) {
        if (value == null || IPV4.matcher(value).matches()) {
            return value;
        }
        int zone = value.indexOf('%');
        String literal = zone < 0 ? value : value.substring(0, zone);
        if (!IPV6_CHARACTERS.matcher(literal).matches()) {
            return null;
        }
        try {
            // In brackets, Java accepts nothing but an IPv6 literal, so this cannot cause a DNS lookup.
            InetAddress address = InetAddress.getByName("[" + literal + "]");
            // IPv4-mapped addresses such as ::ffff:203.0.113.1 come back as plain IPv4.
            return address instanceof Inet6Address ? prefix64(address.getAddress()) : address.getHostAddress();
        } catch (UnknownHostException ex) {
            return null;
        }
    }

    private static String prefix64(byte[] address) {
        StringBuilder prefix = new StringBuilder();
        for (int i = 0; i < 8; i += 2) {
            prefix.append(Integer.toHexString((address[i] & 0xff) << 8 | address[i + 1] & 0xff)).append(':');
        }
        return prefix.append(":/64").toString();
    }
}
