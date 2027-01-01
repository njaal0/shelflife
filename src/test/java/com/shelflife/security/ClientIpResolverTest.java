package com.shelflife.security;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mock.web.MockHttpServletRequest;

import static org.junit.jupiter.api.Assertions.assertEquals;

@ExtendWith(OutputCaptureExtension.class)
class ClientIpResolverTest {

    private static final String SOCKET_ADDRESS = "10.0.0.1";

    @Test
    void resolve_shouldIgnoreTheHeaderByDefault() {
        assertEquals(SOCKET_ADDRESS, resolve(0, "198.51.100.1"));
    }

    @Test
    void resolve_shouldWarnOnceWhenAProxyLooksUnconfigured(CapturedOutput output) {
        ClientIpResolver resolver = new ClientIpResolver(0);
        MockHttpServletRequest request = new MockHttpServletRequest();
        resolver.resolve(request);
        assertEquals(0, output.getOut().split("APP_RATE_LIMIT_TRUSTED_PROXY_COUNT", -1).length - 1);

        request.addHeader("X-Forwarded-For", "198.51.100.1");
        resolver.resolve(request);
        resolver.resolve(request);

        assertEquals(1, output.getOut().split("APP_RATE_LIMIT_TRUSTED_PROXY_COUNT", -1).length - 1);
    }

    @Test
    void resolve_shouldCountTrustedProxiesFromTheRight() {
        assertEquals("203.0.113.1", resolve(1, "fake, 203.0.113.1"));
        assertEquals("203.0.113.1", resolve(2, "fake, 203.0.113.1, 10.0.0.2"));
    }

    @Test
    void resolve_shouldCombineSeveralHeaderLines() {
        assertEquals("203.0.113.1", resolve(1, "fake", "203.0.113.1"));
        assertEquals("203.0.113.1", resolve(2, "fake, 203.0.113.1", "10.0.0.2"));
    }

    @Test
    void resolve_shouldUseTheSocketAddressWhenThereAreTooFewAddresses() {
        assertEquals(SOCKET_ADDRESS, resolve(1));
        assertEquals(SOCKET_ADDRESS, resolve(1, ""));
        assertEquals(SOCKET_ADDRESS, resolve(2, "203.0.113.1"));
    }

    @ParameterizedTest
    @CsvSource({
            "2001:db8:1:2::1, 2001:db8:1:2::/64",
            "2001:DB8:1:2:ffff:ffff:ffff:ffff, 2001:db8:1:2::/64",
            "2001:0db8:0001:0002:0:0:0:1, 2001:db8:1:2::/64",
            "2001:db8:1:3::1, 2001:db8:1:3::/64",
            "fe80::1%en0, fe80:0:0:0::/64",
            "0:0:0:0:0:0:0:1, 0:0:0:0::/64"
    })
    void resolve_shouldUseThePrefixOfIpv6Addresses(String address, String key) {
        assertEquals(key, resolve(1, address));
        assertEquals(key, resolveSocket(address));
    }

    @ParameterizedTest
    @ValueSource(strings = {"203.0.113.1", "::ffff:203.0.113.1", "::FFFF:cb00:7101", "0:0:0:0:0:ffff:203.0.113.1"})
    void resolve_shouldKeepIpv4AddressesWhole(String address) {
        assertEquals("203.0.113.1", resolve(1, address));
        assertEquals("203.0.113.1", resolveSocket(address));
    }

    @ParameterizedTest
    @ValueSource(strings = {"localhost", "example.com", "unknown", "cafe", "dead.beef", "1", "1.2.3", "256.1.1.1",
            "203.0.113.1:5000", "2001:db8::1::2", ":", "[2001:db8::1]", "%", "::1]", "1.2.3.4%1", "1:2:3:4:5:6:7:8:9"})
    void resolve_shouldUseTheSocketAddressInsteadOfAnythingElse(String value) {
        assertEquals(SOCKET_ADDRESS, resolve(1, value));
    }

    private String resolveSocket(String address) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr(address);
        return new ClientIpResolver(0).resolve(request);
    }

    private String resolve(int trustedProxyCount, String... forwardedForLines) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr(SOCKET_ADDRESS);
        for (String line : forwardedForLines) {
            request.addHeader("X-Forwarded-For", line);
        }
        return new ClientIpResolver(trustedProxyCount).resolve(request);
    }
}
